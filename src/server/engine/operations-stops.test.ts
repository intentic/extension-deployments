import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { daemonDeploys } from "./daemon.js";
import { type JsonDoc, memoryDoc } from "./doc.js";
import { createDeploysEngine } from "./engine.js";
import { engineFixture, eventually, type FakeDaemon, fakeDaemon, NO_REMOTE, restack, stackRepo } from "./engine.testing.js";
import { BACK, computer, OPERATED, PACE, stackAt, STAYS, type Step, UP } from "./operations.testing.js";
import { type DeployRecord, deploysStore, isLive, type RecordsFile } from "./records.js";

// Deploys handed to the computer whole (operations.ts), with the switch on and THIS BACKEND STOPPED AT EVERY SINGLE THING IT
// DOES, before and after it: each write of its records and each call to the daemon. Another backend then starts on the same
// records, and the history, the events and what the computer was told must be what they are when nothing stops. What it is
// given, and every other way there and back, is operations-paths.test.ts's.

let root: string;
beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "deployments-operations-"));
});
afterEach(async () => {
    await rm(root, { recursive: true, force: true });
});

// The history without what differs between two runs of the same thing: ids become their place in it.
const told = (records: readonly DeployRecord[]) => {
    const names = new Map(records.map((record, index) => [record.id, `#${index}`]));
    const named = (text: string): string => text.replace(/dep-[0-9a-z]+-[0-9a-f]+/gu, (id) => names.get(id) ?? "?");
    return JSON.parse(
        named(JSON.stringify(records.map(({ queuedAt: _queued, startedAt: _started, endedAt, ...record }) => ({ ...record, ended: endedAt !== undefined })))),
    ) as readonly Partial<DeployRecord>[];
};
const events = (daemon: FakeDaemon): string[] => {
    const sent = new Map(daemon.calls.filter((call) => call.path.startsWith("/listeners/")).map((call) => [call.headers["idempotency-key"], call.body as { type: string; content: string }]));
    return [...sent.values()].map(({ type }) => type);
};

// ---- a backend that can be stopped ------------------------------------------------------------------------------------

interface Fuse {
    readonly at: number;
    readonly when: "before" | "after";
}
// One run of the backend over `records` and the daemon: once its fuse has burnt down, nothing it does happens any more.
const backend = (daemon: FakeDaemon, records: JsonDoc<RecordsFile>, fuse?: Fuse) => {
    let changes = 0;
    let dead = false;
    let burnt: () => void = () => {};
    const died = new Promise<void>((resolve) => {
        burnt = resolve;
    });
    const change = async <T>(act: () => Promise<T>): Promise<T> => {
        const never = (): Promise<T> => new Promise<T>(() => {});
        if (dead) {
            return await never();
        }
        changes += 1;
        if (changes !== fuse?.at) {
            const answer = await act();
            // one that was under way when it died is not heard back from
            return dead ? await never() : answer;
        }
        dead = true;
        if (fuse.when === "after") {
            await act().catch(() => undefined);
        }
        burnt();
        return await never();
    };
    const engine = createDeploysEngine({
        root,
        store: deploysStore({ read: async () => (dead ? await new Promise<RecordsFile>(() => {}) : await records.read()), update: async (edit) => await change(async () => await records.update(edit)) }),
        daemon: daemonDeploys(async (path, init) => (init?.method === "POST" ? await change(async () => await daemon.request(path, init)) : await daemon.request(path, init))),
        logger: { warn: () => {}, info: () => {} },
        fetchRemote: NO_REMOTE,
        handsOver: true,
        pace: PACE,
    });
    return { engine, died, changes: () => changes };
};

const settledDown = async (records: JsonDoc<RecordsFile>, engine: { readonly stop: () => Promise<void> }): Promise<readonly DeployRecord[]> => {
    const read = async (): Promise<readonly DeployRecord[]> => Object.values(await records.read());
    await eventually(async () => (await read()).every((record) => !isLive(record) && record.operation?.stands !== "open"));
    // waits for the lanes, and so for what is told to the computer after the last word is written
    await engine.stop();
    return await deploysStore(records).all();
};

interface Case {
    readonly name: string;
    readonly steps: readonly Step[];
    // The history it leaves, newest first, by outcome and what set it off.
    readonly history: readonly string[];
    readonly events: readonly string[];
}
const CASES: readonly Case[] = [
    { name: "one that comes up", steps: UP, history: ["succeeded manual", "succeeded manual"], events: ["deploy_succeeded"] },
    { name: "one the computer goes back from by itself", steps: BACK, history: ["succeeded rollback", "rolled-back manual", "succeeded manual"], events: ["deploy_succeeded", "deploy_rolled_back"] },
    { name: "one the computer leaves for this backend to roll back", steps: STAYS, history: ["succeeded rollback", "rolled-back manual", "succeeded manual"], events: ["deploy_succeeded", "deploy_rolled_back"] },
];

describe.each(CASES)("$name", ({ steps, history, events: expected }) => {
    // A first version that came up, handed over with the switch on, and the next one asked for.
    const prepared = async () => {
        const first = await stackRepo(root, "shop", [stackAt(60)]);
        const next = await restack(root, "shop", [stackAt(90)], "two");
        const there = computer((commit) => (commit === next ? steps : UP));
        const setUp = fakeDaemon({ devices: [OPERATED], deploy: there.answer });
        const records = memoryDoc<RecordsFile>({});
        const { engine } = engineFixture(root, setUp, records, { handsOver: true, pace: PACE });
        expect((await engine.settled((await engine.enqueue({ repo: "shop", stack: "web", commit: first, trigger: { kind: "manual" } })).id)).outcome).toBe("succeeded");
        await engine.stop();
        return { next, records: records.peek() };
    };

    test("is written down and told the same wherever this backend stops, and carried out once", { timeout: 120_000 }, async () => {
        const world = await prepared();
        const run = async (fuses: readonly Fuse[]) => {
            const there = computer((commit) => (commit === world.next ? steps : UP));
            const daemon = fakeDaemon({ devices: [OPERATED], deploy: there.answer });
            const records = memoryDoc<RecordsFile>(world.records);
            let asked = false;
            for (const fuse of [...fuses, undefined]) {
                const life = backend(daemon, records, fuse);
                const work = (async () => {
                    await life.engine.start();
                    // Pressed again by whoever saw nothing come of it.
                    if (!asked || Object.keys(records.peek()).length === 1) {
                        asked = true;
                        await life.engine.enqueue({ repo: "shop", stack: "web", commit: world.next, trigger: { kind: "manual" } });
                    }
                    return await settledDown(records, life.engine);
                })();
                const ended = await Promise.race([work, life.died.then(() => undefined)]);
                if (ended !== undefined) {
                    return { there, daemon, records: ended, changes: life.changes() };
                }
            }
            throw new Error("unreachable: the last backend has no fuse");
        };
        const whole = await run([]);
        expect(whole.records.map(({ outcome, trigger }) => `${outcome} ${trigger.kind}`)).toEqual(history);
        expect(events(whole.daemon)).toEqual(expected);
        const story = told(whole.records);
        const cases = Array.from({ length: whole.changes }, (_, index) => index + 1).flatMap((at): (readonly Fuse[])[] => [
            [{ at, when: "before" }],
            [{ at, when: "after" }],
            [{ at, when: "after" }, { at: 1 + ((at * 3) % 7), when: "after" }],
        ]);
        await Promise.all(
            cases.map(async (fuses) => {
                const { there, daemon, records } = await run(fuses);
                expect({ fuses, story: told(records) }).toEqual({ fuses, story });
                // The commit once, and the backend's own rollback of it at most once.
                expect({ fuses, begun: there.begun.map(({ commit }) => commit) }).toEqual({ fuses, begun: whole.there.begun.map(({ commit }) => commit) });
                expect(there.driven).toEqual([]);
                // An event is lost only when it stopped between a record's last word and telling it, as it always was.
                expect(expected).toEqual(expect.arrayContaining(events(daemon)));
            }),
        );
    });
});
