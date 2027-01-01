import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { type EngineDeps, type EnqueueRequest, RESTARTED } from "./engine.js";
import { DIGESTS, engineFixture, eventually, type FakeDaemon, fakeDaemon, refusal, restack, ROG, stackRepo } from "./engine.testing.js";
import { LIMIT_SECONDS } from "./operations.js";
import { BACK, computer, OPERATED, PACE, stackAt, STAYS, type Step, UP } from "./operations.testing.js";
import type { DeployRecord } from "./records.js";

// Deploys handed to the computer whole (operations.ts): the switch, who is driven as before, what the computer is given to
// go back to, and each way an answer can be missing or late. This backend stopped half-way is operations-stops.test.ts's.

let root: string;
beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "deployments-operations-"));
});
afterEach(async () => {
    await rm(root, { recursive: true, force: true });
});

type Over = Pick<EngineDeps, "handsOver" | "pace" | "lifetime" | "hold" | "now">;
const ON: Over = { handsOver: true, pace: PACE };
const WEB = { repo: "shop", stack: "web" };

const deployed = async (engine: { readonly enqueue: (request: EnqueueRequest) => Promise<DeployRecord>; readonly settled: (id: string) => Promise<DeployRecord> }, commit: string, trigger: DeployRecord["trigger"] = { kind: "manual" }) =>
    await engine.settled((await engine.enqueue({ ...WEB, commit, trigger })).id);

// A computer whose steps the test names by commit, and an engine over it. `reach` answers instead of the computer.
const over = async (steps: Record<string, readonly Step[]> = {}, options: Over = ON, devices = [OPERATED]) => {
    const there = computer((commit) => steps[commit] ?? UP);
    const daemon: FakeDaemon = fakeDaemon({ devices, deploy: there.answer });
    return { there, daemon, ...engineFixture(root, daemon, undefined, options) };
};
const asks = (daemon: FakeDaemon): (string | undefined)[] => daemon.deploys().map((call) => (call.body as { operation?: { ask: string } }).operation?.ask);

describe("the switch", () => {
    test("is on: a computer that can take a deploy whole is handed it with nothing said", async () => {
        const { engine, there } = await over({}, { pace: PACE });
        const done = await deployed(engine, await stackRepo(root, "shop", [stackAt(60)]));
        expect(done).toMatchObject({ outcome: "succeeded", operation: { stands: "settled" } });
        expect([there.begun.length, there.driven.length]).toEqual([1, 0]);
    });

    test("off, such a computer is driven as before, and nothing is written of it", async () => {
        const { engine, there, daemon } = await over({}, { handsOver: false });
        const done = await deployed(engine, await stackRepo(root, "shop", [stackAt(60)]));
        expect(done.outcome).toBe("succeeded");
        expect(done.operation).toBeUndefined();
        expect(asks(daemon)).toEqual([undefined]);
        expect(there.begun).toEqual([]);
    });

    test("turned off again, what was handed over while it was on is still asked for", async () => {
        const commit = await stackRepo(root, "shop", [stackAt(60)]);
        const cut = new AbortController();
        const first = await over({ [commit]: [...Array.from({ length: 40 }, () => ({ state: "running" })), { state: "succeeded" }] }, { ...ON, lifetime: cut.signal });
        const { id } = await first.engine.enqueue({ ...WEB, commit, trigger: { kind: "manual" } });
        await eventually(() => first.there.held.size === 1);
        cut.abort();
        await first.engine.stop();
        expect((await first.engine.records())[0]).toMatchObject({ outcome: "running", operation: { stands: "open" }, deviceId: "rog" });
        const daemon = fakeDaemon({ devices: [OPERATED], deploy: first.there.answer });
        const second = engineFixture(root, daemon, first.records, { handsOver: false, pace: PACE });
        await second.engine.start();
        expect(await second.engine.settled(id)).toMatchObject({ outcome: "succeeded", operation: { stands: "settled" } });
        expect(first.there.begun).toHaveLength(1);
    });
});

describe("driven from here as before", () => {
    test("when the computer's agent takes no whole deploys", async () => {
        const { engine, there, daemon } = await over({}, ON, [ROG]);
        const done = await deployed(engine, await stackRepo(root, "shop", [stackAt(60)]));
        expect(done.outcome).toBe("succeeded");
        expect(done.operation).toBeUndefined();
        expect(asks(daemon)).toEqual([undefined]);
        expect(there.driven).toHaveLength(1);
    });

    test("when the sandbox knows no operations: it refuses the field, which is said once, and the deploy goes on", async () => {
        const { engine, there, daemon, logged } = await over();
        there.instead.next = () => refusal(400, "Input validation failed");
        const done = await deployed(engine, await stackRepo(root, "shop", [stackAt(60)]));
        expect(done.outcome).toBe("succeeded");
        expect(asks(daemon)).toEqual(["start", undefined]);
        expect(logged.filter((line) => line.includes("driven from here, as before"))).toHaveLength(1);
    });

    test("and one of those a restart cut is still ended as unknown", async () => {
        const commit = await stackRepo(root, "shop", [stackAt(60)]);
        const cut = new AbortController();
        const daemon = fakeDaemon({ devices: [ROG], deploy: () => new Promise<Response>(() => {}) });
        const first = engineFixture(root, daemon, undefined, { ...ON, lifetime: cut.signal });
        const { id } = await first.engine.enqueue({ ...WEB, commit, trigger: { kind: "manual" } });
        await eventually(() => daemon.deploys().length === 1);
        const second = engineFixture(root, fakeDaemon({ devices: [ROG] }), first.records, ON);
        await second.engine.start();
        expect(await second.engine.settled(id)).toMatchObject({ outcome: "failed", error: RESTARTED });
        cut.abort();
    });
});

describe("what the computer is given", () => {
    test("the operation is the deploy's own record, with nothing to go back to the first time and the last good version after", async () => {
        const first = await stackRepo(root, "shop", [stackAt(60)]);
        const { engine, there } = await over();
        const one = await deployed(engine, first);
        const next = await restack(root, "shop", [stackAt(90)], "two");
        const two = await deployed(engine, next);
        expect(there.begun.map(({ input }) => input.operation)).toEqual([
            { id: one.id, ask: "start", limitSeconds: LIMIT_SECONDS },
            { id: two.id, ask: "start", limitSeconds: LIMIT_SECONDS, back: { commit: first, envDigest: "e".repeat(64), health: { timeoutSeconds: 60, http: [] }, hooks: { preDeploy: "migrate 60" }, pins: DIGESTS } },
        ]);
        expect(there.begun[1]?.input).toMatchObject({ commit: next, mode: "images", health: { timeoutSeconds: 90 }, hooks: { preDeploy: "migrate 90" } });
        expect(two.operation).toEqual({ stands: "settled", backTo: one.id });
        expect(there.collected).toEqual([one.id, two.id]);
    });

    test("nothing to go back to for a stack that stays as it is, for a rollback, or when the last good one ran elsewhere", async () => {
        const { onFailure: _stays, ...stays } = stackAt(60);
        const first = await stackRepo(root, "shop", [{ ...stays, onFailure: "stay" } as never]);
        const devices = [OPERATED, { ...OPERATED, key: "z440", label: "z440", card: "z440", hostId: "z440" }];
        const { engine, there } = await over({}, ON, devices);
        await deployed(engine, first);
        await deployed(engine, await restack(root, "shop", [{ ...stays, onFailure: "stay" } as never], "two"));
        const elsewhere = await restack(root, "shop", [{ ...stackAt(60), device: "z440" }], "three");
        await deployed(engine, elsewhere);
        await engine.settled((await engine.rollback(WEB)).id);
        expect(there.begun).toHaveLength(4);
        expect(there.begun.map(({ input }) => input.operation?.back)).toEqual([undefined, undefined, undefined, undefined]);
    });
});

// Its new version may have written what the old one cannot read (2027-01-01), so neither side puts the old one back.
test("a stack that stays as it is ends failed, with no rollback from the computer or from here", async () => {
    const stays = { ...stackAt(60), onFailure: "stay" as const };
    const first = await stackRepo(root, "shop", [stays]);
    const next = await restack(root, "shop", [stays], "two");
    const { engine, there } = await over({ [next]: STAYS });
    await deployed(engine, first);
    const failed = await deployed(engine, next);
    expect(failed).toMatchObject({ outcome: "failed", error: "web is unhealthy", operation: { stands: "settled" } });
    expect(failed.rolledBackTo).toBeUndefined();
    expect((await engine.records()).map(({ commit }) => commit)).toEqual([next, first]);
    expect(there.begun.map(({ commit, input }) => [commit, input.operation?.back])).toEqual([
        [first, undefined],
        [next, undefined],
    ]);
    expect(there.driven).toEqual([]);
});

describe("while it runs", () => {
    test("the work is let go of once the computer has it, and going back shows as it shows today", async () => {
        const first = await stackRepo(root, "shop", [stackAt(60)]);
        const next = await restack(root, "shop", [stackAt(90)], "two");
        const held: string[] = [];
        const { engine, there, daemon } = await over({ [next]: BACK }, { ...ON, hold: (label) => (held.push(label), { dispose: () => void held.splice(held.indexOf(label), 1) }) });
        await deployed(engine, first);
        const seen: string[][] = [];
        engine.onDeployRecord(() => {
            void engine.records().then((all) => seen.push(all.map(({ outcome, trigger }) => `${outcome} ${trigger.kind}`)));
        });
        const holds: number[] = [];
        there.instead.next = (ask) => {
            holds.push(ask === "start" ? held.length : -held.length);
            return undefined;
        };
        const done = await deployed(engine, next);
        // held while it is handed over, and by nobody from the first answer on
        expect(holds[0]).toBe(1);
        expect(holds.slice(1).every((count) => count === 0)).toBe(true);
        await eventually(() => seen.at(-1)?.[1] === "rolled-back manual");
        // failed, and its rollback running, before either has ended
        expect(seen).toContainEqual(["running rollback", "failed manual", "succeeded manual"]);
        expect(done).toMatchObject({ outcome: "rolled-back", error: "web is unhealthy" });
        const [back] = await engine.records();
        expect(back).toMatchObject({ outcome: "succeeded", commit: first, digests: DIGESTS, envDigest: "b".repeat(64), healthySeconds: 3, outputTail: "back up", deviceId: "rog" });
        expect(back?.trigger.detail).toMatch(/^after dep-\S+ failed, back to dep-\S+$/);
        expect(daemon.messages.map(({ type }) => type)).toEqual(["deploy_succeeded", "deploy_succeeded", "deploy_rolled_back"]);
    });

    test("going back failed as well: both records say so, and no second rollback is set off from here", async () => {
        const first = await stackRepo(root, "shop", [stackAt(60)]);
        const next = await restack(root, "shop", [stackAt(90)], "two");
        const { engine, there } = await over({ [next]: [{ state: "failed", error: "web is unhealthy", back: { ok: false, error: "disk full" } }] });
        await deployed(engine, first);
        const done = await deployed(engine, next);
        const [back] = await engine.records();
        expect(back).toMatchObject({ outcome: "failed", error: "disk full", trigger: { kind: "rollback" } });
        expect(done.outcome).toBe("failed");
        expect(done.error).toMatch(/^web is unhealthy Going back to [0-9a-f]{12} \(dep-\S+\) failed too: see dep-\S+\.$/);
        expect(there.begun).toHaveLength(2);
    });
});

describe("an answer that is late or missing", () => {
    test("the computer goes away under the deploy and comes back: asked after until then, begun once", async () => {
        const { engine, there, daemon } = await over();
        let away = 12;
        there.instead.next = (ask) => (ask !== "collect" && there.begun.length === 1 && away-- > 0 ? refusal(away % 2 === 0 ? 409 : 502, "rog is offline") : undefined);
        const done = await deployed(engine, await stackRepo(root, "shop", [stackAt(60)]));
        expect(done.outcome).toBe("succeeded");
        expect(there.begun).toHaveLength(1);
        expect(asks(daemon).filter((ask) => ask === "start")).toHaveLength(1);
    });

    test("refused before it was taken is refused in the daemon's words, as before", async () => {
        const { engine, there } = await over();
        there.instead.next = () => refusal(409, `"rog" is offline`);
        const done = await deployed(engine, await stackRepo(root, "shop", [stackAt(60)]));
        expect(done).toMatchObject({ outcome: "refused", error: `"rog" is offline` });
        expect(done.operation?.stands).not.toBe("open");
        expect(there.begun).toEqual([]);
    });

    test("the hand-over was lost: the computer has none of it, and is handed it again, three times at most", async () => {
        const { engine, there, daemon } = await over();
        let lost = 1;
        there.instead.next = (ask) => (ask === "start" && lost-- > 0 ? refusal(502, "the link dropped") : undefined);
        const commit = await stackRepo(root, "shop", [stackAt(60)]);
        expect((await deployed(engine, commit)).outcome).toBe("succeeded");
        expect(there.begun).toHaveLength(1);
        there.instead.next = (ask) => (ask === "start" ? refusal(502, "the link dropped") : undefined);
        const before = asks(daemon).length;
        const done = await deployed(engine, await restack(root, "shop", [stackAt(90)], "two"));
        expect(done).toMatchObject({ outcome: "failed", error: "the link dropped" });
        expect(asks(daemon).slice(before)).toEqual(["start", "follow", "start", "follow", "start", "follow"]);
        // Nothing of it ran, so nothing is rolled back.
        expect(await engine.records()).toHaveLength(2);
    });

    test("never heard of again: written down as failed in time, and as it really ended before the stack's next deploy", async () => {
        const first = await stackRepo(root, "shop", [stackAt(60)]);
        const next = await restack(root, "shop", [stackAt(90)], "two");
        const last = await restack(root, "shop", [stackAt(95)], "three");
        const { engine, there, daemon } = await over({ [next]: BACK }, { ...ON, pace: { ...PACE, patienceMs: 40 } });
        const good = await deployed(engine, first);
        there.instead.next = (ask) => (ask === "follow" ? refusal(502, "rog did not answer") : undefined);
        const lost = await deployed(engine, next);
        expect(lost).toMatchObject({ outcome: "failed", error: expect.stringMatching(/^rog did not answer\. How it ended on the computer is unknown/u), operation: { stands: "lost", backTo: good.id } });
        expect(await engine.records()).toHaveLength(2);
        // still away: left as it is, and the next deploy says why it cannot go either
        there.instead.next = () => refusal(409, "rog is offline");
        expect((await deployed(engine, last)).outcome).toBe("refused");
        expect((await engine.records()).find(({ id }) => id === lost.id)?.operation?.stands).toBe("lost");
        // it finished by itself meanwhile
        const one = there.held.get(lost.id);
        expect(one).toBeDefined();
        if (one !== undefined) {
            one.at = BACK.length;
        }
        there.instead.next = undefined;
        expect((await deployed(engine, last)).outcome).toBe("succeeded");
        const settled = (await engine.records()).find(({ id }) => id === lost.id);
        expect(settled).toMatchObject({ outcome: "rolled-back", rolledBackTo: good.id, error: "web is unhealthy", operation: { stands: "settled" } });
        // Told once, as failed, when it was.
        expect(daemon.messages.map(({ type }) => type)).toEqual(["deploy_succeeded", "deploy_failed", "deploy_refused", "deploy_succeeded"]);
    });

    test("the computer left it as it is: the rollback set off from here is handed over the same way, with nothing to go back to", async () => {
        const first = await stackRepo(root, "shop", [stackAt(60)]);
        const next = await restack(root, "shop", [stackAt(90)], "two");
        const { engine, there } = await over({ [next]: STAYS });
        const good = await deployed(engine, first);
        const done = await deployed(engine, next);
        expect(done).toMatchObject({ outcome: "rolled-back", rolledBackTo: good.id });
        const back = there.begun.at(-1);
        expect(back?.commit).toBe(first);
        expect(back?.input).toMatchObject({ pins: DIGESTS, operation: { ask: "start" } });
        expect(back?.input.operation?.back).toBeUndefined();
        await eventually(() => there.held.size === 0);
    });
});
