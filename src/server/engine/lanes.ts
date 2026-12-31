import { errorMessage } from "@intentic/base/errors";
import type { Disposable } from "@intentic/extension-api";
import type { ListenerMessageWire } from "../../deploysWire.js";
import { deployMessageOf } from "./events.js";
import { type DeployRecord, type DeploysStore, isLive, recordId, stackKey } from "./records.js";
import { type Attempted, attemptDeploy, clipped, declaredAt, type Handing, resumeDeploy, type RunDeps, tailOf } from "./run.js";

// THE ENGINE'S MOVING PARTS (engine.ts assembles them and says what the whole does): the record book every write goes
// through, the run of one record (its rollback included), and the lanes that run each stack's records one at a time.

export interface Logger {
    readonly warn: (message: string) => void;
    readonly info?: (message: string) => void;
}

export interface BookDeps {
    readonly store: DeploysStore;
    // A `deploys` listener message to the owner's automations (POST /listeners/deploys/dispatch).
    readonly dispatch: (message: ListenerMessageWire) => Promise<void>;
    readonly logger: Logger;
    readonly now: () => number;
    // Says the backend is working, so a restart that can wait waits for the deploy (`api.work.hold`).
    readonly hold?: ((label: string) => Disposable) | undefined;
}

// Every write of a record goes through here: told to the in-process listeners each time, and at its end to the owner's
// automations and to whoever waits on it.
export const createRecordBook = (deps: BookDeps) => {
    const listeners = new Set<(record: DeployRecord) => void>();
    // Told once per record, when the engine is done with it: what `settled` waits on.
    const endings = new Set<(record: DeployRecord) => void>();
    // Records whose handling has not finished: a failed one stays here while its rollback runs.
    const handling = new Set<string>();
    const stamp = (): string => new Date(deps.now()).toISOString();
    const publish = (record: DeployRecord): void => {
        for (const listener of listeners) {
            try {
                listener(record);
            } catch (error) {
                deps.logger.warn(`deploys: a listener failed on ${record.id}: ${errorMessage(error)}`);
            }
        }
    };
    const settle = (record: DeployRecord): void => {
        for (const ending of [...endings]) {
            ending(record);
        }
    };
    const announce = async (record: DeployRecord): Promise<void> => {
        const message = deployMessageOf(record, new Date(deps.now()));
        if (message !== undefined) {
            await deps.dispatch(message).catch((error: unknown) => deps.logger.warn(`deploys: the event for ${record.id} could not be dispatched: ${errorMessage(error)}`));
        }
    };
    const write = async (id: string, change: Partial<DeployRecord>): Promise<DeployRecord | undefined> => {
        const record = await deps.store.update(id, (current) => ({ ...current, ...change }));
        if (record !== undefined) {
            publish(record);
        }
        return record;
    };
    // A record's last word: written, told to every listener and automation, and settled.
    const end = async (id: string, change: Partial<DeployRecord>): Promise<DeployRecord | undefined> => {
        const record = await write(id, { ...change, endedAt: stamp() });
        if (record !== undefined) {
            await announce(record);
            settle(record);
        }
        return record;
    };
    const supersededBy =
        (newer: DeployRecord) =>
        (waiting: DeployRecord): DeployRecord => ({
            ...waiting,
            outcome: "superseded",
            endedAt: stamp(),
            error: `A newer deploy (${newer.id}, at ${newer.commit.slice(0, 12)}) replaced it while it waited.`,
        });
    return { store: deps.store, now: deps.now, logger: deps.logger, hold: deps.hold, stamp, listeners, endings, handling, publish, settle, write, end, supersededBy };
};
export type RecordBook = ReturnType<typeof createRecordBook>;

// The newest deploy of the stack that came up, other than `except`.
export const lastGood = async (book: Pick<RecordBook, "store">, repo: string, stack: string, except?: string): Promise<DeployRecord | undefined> =>
    (await book.store.all()).find((record) => record.repo === repo && record.stack === stack && record.outcome === "succeeded" && record.id !== except);

// How an attempt ended, as its record says it; `closed` goes with the record's last word: of a deploy handed over whole,
// that nothing of it is left to settle or that nobody answered for it, and of any other, nothing.
const ended = (tried: Attempted): Partial<DeployRecord> => tried.fields;
const closed = (tried: Attempted): Partial<DeployRecord> => (tried.operation === "open" ? {} : { operation: tried.operation });
// A record as it begins to run, when it may be handed over whole: a restart from here on asks after it.
const begins = (run: RunDeps): Partial<DeployRecord> => (run.handsOver === true ? { operation: { stands: "open" } } : {});

// The rollback of `failed`, as it begins: back to `previous`, with the images that one ran pinned by digest.
const rollbackDetail = (failed: DeployRecord): string => `after ${failed.id} failed`;
const beginBack = async (book: RecordBook, failed: DeployRecord, previous: DeployRecord, more: Partial<DeployRecord> = {}): Promise<DeployRecord> => {
    const record: DeployRecord = {
        id: recordId(book.now()),
        repo: failed.repo,
        stack: failed.stack,
        device: previous.device,
        commit: previous.commit,
        ...(previous.ref === undefined ? {} : { ref: previous.ref }),
        trigger: { kind: "rollback", detail: `${rollbackDetail(failed)}, back to ${previous.id}` },
        outcome: "running",
        queuedAt: book.stamp(),
        startedAt: book.stamp(),
        secretNames: [],
        ...(previous.digests === undefined ? {} : { pins: previous.digests }),
        ...more,
    };
    await book.store.put(record);
    book.publish(record);
    return record;
};

// The one an earlier run of this backend began for `failed`, if it did.
const begunBack = async (book: RecordBook, failed: DeployRecord): Promise<DeployRecord | undefined> =>
    (await book.store.all()).find(
        (record) => record.repo === failed.repo && record.stack === failed.stack && record.trigger.kind === "rollback" && record.trigger.detail?.startsWith(rollbackDetail(failed)) === true,
    );

// Puts the stack back on `previous` after `failed` broke it: a record of its own, run in the failed one's lane.
const rollBack = async (book: RecordBook, run: RunDeps, failed: DeployRecord, previous: DeployRecord): Promise<DeployRecord | undefined> => {
    const begun = await begunBack(book, failed);
    if (begun !== undefined && !isLive(begun)) {
        return begun;
    }
    const record = begun ?? (await beginBack(book, failed, previous, begins(run)));
    const handing = handingOf(book, run, record, () => {});
    const tried = begun === undefined ? await attemptDeploy(run, record, false, run.handsOver === true ? handing : undefined) : await resumeDeploy(run, record, false, handing, { again: true });
    if (tried.interrupted === true) {
        return undefined;
    }
    const back = await book.end(record.id, { ...ended(tried), ...closed(tried) });
    await tried.letGo?.();
    return back;
};

// ---- a deploy handed over whole (operations.ts) ----

// What the engine is asked for and told while the computer carries out `record`.
const handingOf = (book: RecordBook, run: RunDeps, record: DeployRecord, taken: () => void): Handing => ({
    back: async (deviceId, spec) => {
        if (spec.onFailure !== "rollback" || record.trigger.kind === "rollback") {
            return undefined;
        }
        const previous = await lastGood(book, record.repo, record.stack, record.id);
        // One that ran on another computer is not there to go back to; the engine rolls back to it itself.
        const declared = previous?.deviceId === deviceId ? await declaredAt(run, previous) : undefined;
        if (previous === undefined || declared === undefined || "refusal" in declared) {
            return undefined;
        }
        const { health, hooks } = declared.spec;
        const to = {
            commit: previous.commit,
            ...(previous.envDigest === undefined ? {} : { envDigest: previous.envDigest }),
            ...(health === undefined ? {} : { health }),
            ...(hooks.preDeploy === undefined && hooks.postDeploy === undefined ? {} : { hooks }),
            ...(previous.digests === undefined ? {} : { pins: previous.digests }),
        };
        return { id: previous.id, to };
    },
    // Told to nobody: what the board and the forge read of a deploy that runs has not changed.
    opened: async (deviceId, backTo) => {
        await book.store.update(record.id, (current) => ({ ...current, deviceId, operation: { stands: "open", ...(backTo === undefined ? {} : { backTo }) } }));
    },
    driven: async () => {
        await book.store.update(record.id, (current) => ({ ...current, operation: undefined }));
    },
    taken,
    goingBack: async (failed) => {
        await showGoingBack(book, record, failed);
    },
});

// The failed deploy written as failed, and the rollback the computer runs by itself as one that is running: once each,
// however often it is heard of.
const showGoingBack = async (book: RecordBook, failed: DeployRecord, tried: Attempted): Promise<{ readonly begun: DeployRecord; readonly previous: DeployRecord } | undefined> => {
    const backTo = (await book.store.get(failed.id))?.operation?.backTo;
    const previous = backTo === undefined ? undefined : await book.store.get(backTo);
    if (previous === undefined) {
        return undefined;
    }
    const begun = await begunBack(book, failed);
    if (begun !== undefined) {
        return { begun, previous };
    }
    await book.write(failed.id, { ...ended(tried), endedAt: book.stamp() });
    return { begun: await beginBack(book, failed, previous), previous };
};

// The rollback the computer ran by itself, as its record: what ran is what `previous` ran, its secrets as they were then.
const endBackThere = async (book: RecordBook, failed: DeployRecord, tried: Attempted, back: NonNullable<Attempted["wentBack"]>): Promise<DeployRecord | undefined> => {
    const shown = await showGoingBack(book, failed, tried);
    if (shown === undefined || !isLive(shown.begun)) {
        return shown?.begun;
    }
    const { begun, previous } = shown;
    return await book.end(begun.id, {
        outcome: back.ok ? "succeeded" : "failed",
        ...(tried.fields.deviceId === undefined ? {} : { deviceId: tried.fields.deviceId }),
        secretNames: previous.secretNames,
        ...(previous.secretMarks === undefined ? {} : { secretMarks: previous.secretMarks }),
        ...(back.digests === undefined ? {} : { digests: back.digests }),
        ...(back.envDigest === undefined ? {} : { envDigest: back.envDigest }),
        ...(back.healthySeconds === undefined ? {} : { healthySeconds: back.healthySeconds }),
        ...(back.output === undefined ? {} : { outputTail: tailOf(back.output) }),
        ...(back.error === undefined ? {} : { error: clipped(back.error) }),
    });
};

// ---- how a record ends ----

// Ends a failed attempt: rolled back when the stack asks for it, the machine said it broke, and there is a deploy to go
// back to. A computer that went back by itself has done that already, and it is only written down.
const endFailed = async (book: RecordBook, run: RunDeps, record: DeployRecord, tried: Attempted): Promise<void> => {
    const { wentBack } = tried;
    const wants = wentBack === undefined && tried.brokenOnMachine && tried.spec?.onFailure === "rollback" && record.trigger.kind !== "rollback";
    const previous = wants ? await previousOf(book, record) : undefined;
    const said = tried.fields.error ?? "The deploy failed.";
    if (wentBack === undefined && previous === undefined) {
        const nothing = wants ? " Nothing to roll back to: no earlier deploy of this stack from here came up." : "";
        await book.end(record.id, { ...ended(tried), error: `${said}${nothing}`, ...closed(tried) });
        return;
    }
    let back: DeployRecord | undefined;
    if (wentBack === undefined && previous !== undefined) {
        // Written as failed now, so the board shows it; told once the rollback has ended, as one event.
        await book.write(record.id, { ...ended(tried), endedAt: book.stamp() });
        back = await rollBack(book, run, record, previous);
        if (back === undefined && run.lifetime?.aborted === true) {
            return;
        }
    } else if (wentBack !== undefined) {
        back = await endBackThere(book, record, tried, wentBack);
    }
    const to = previous ?? (await previousOf(book, record));
    if (back?.outcome === "succeeded" || (back === undefined && wentBack?.ok === true)) {
        await book.end(record.id, { ...ended(tried), outcome: "rolled-back", ...(to === undefined ? {} : { rolledBackTo: to.id }), ...closed(tried) });
        return;
    }
    await book.end(record.id, { ...ended(tried), error: `${said} Going back to ${to?.commit.slice(0, 12) ?? "the deploy before"} (${to?.id ?? "unknown"}) failed too: see ${back?.id ?? "its record"}.`, ...closed(tried) });
};

// The deploy a failed one goes back to: the one the computer was told of when it was handed over, else the newest that came
// up. The rollback itself, once it came up, is newer than either.
const previousOf = async (book: RecordBook, record: DeployRecord): Promise<DeployRecord | undefined> => {
    const backTo = (await book.store.get(record.id))?.operation?.backTo;
    const told = backTo === undefined ? undefined : await book.store.get(backTo);
    if (told !== undefined) {
        return told;
    }
    const begun = await begunBack(book, record);
    const named = begun === undefined ? undefined : /, back to (\S+)$/.exec(begun.trigger.detail ?? "")?.[1];
    return named === undefined ? await lastGood(book, record.repo, record.stack, record.id) : await book.store.get(named);
};

// One record, from running to its end. `resumed`: the computer was handed it by an earlier run of this backend.
const executeRecord = async (book: RecordBook, run: RunDeps, record: DeployRecord, resumed = false): Promise<void> => {
    book.handling.add(record.id);
    let held = book.hold?.(`Deploying ${record.stack} to ${record.device}`);
    // Let go once the computer has the deploy: it finishes without this backend, and a restart asks for it by its id.
    const release = (): void => {
        held?.dispose();
        held = undefined;
    };
    try {
        const firstHere = (await lastGood(book, record.repo, record.stack)) === undefined;
        const handing = handingOf(book, run, record, release);
        const attempt = resumed ? resumeDeploy(run, record, firstHere, handing, { again: true }) : attemptDeploy(run, record, firstHere, run.handsOver === true ? handing : undefined);
        const tried = await attempt.catch(
            (error: unknown): Attempted => ({
                fields: { outcome: "failed", error: `The deploy stopped on an error of this extension's own: ${errorMessage(error)}` },
                brokenOnMachine: false,
                operation: "open",
            }),
        );
        if (tried.interrupted === true) {
            // The backend is stopping: left `running`, for the next start to end as unknown, or to ask the computer for.
            return;
        }
        if (tried.fields.outcome === "failed") {
            await endFailed(book, run, record, tried);
        } else {
            await book.end(record.id, { ...ended(tried), ...closed(tried) });
        }
        // Last, once all of it is written here: until then the computer is the only one that knows.
        await tried.letGo?.();
    } finally {
        release();
        book.handling.delete(record.id);
    }
};

// A deploy nobody answered for in all the time it was asked for, asked for once more: how it really ended goes into its
// record, which said `failed`. No event tells of it again. Left as it is while the computer still does not say.
const settleLost = async (book: RecordBook, run: RunDeps, record: DeployRecord): Promise<void> => {
    const quiet: Handing = { back: async () => undefined, opened: async () => {}, driven: async () => {}, taken: () => {}, goingBack: async () => {} };
    const tried = await resumeDeploy(run, record, false, quiet, { again: false, patienceMs: 0 });
    if (tried.operation === "open" || tried.operation?.stands !== "settled") {
        return;
    }
    const to = tried.wentBack?.ok === true ? record.operation?.backTo : undefined;
    const undone = to === undefined ? {} : { outcome: "rolled-back" as const, rolledBackTo: to };
    await book.write(record.id, { error: undefined, ...ended(tried), ...undone, ...closed(tried) });
    await tried.letGo?.();
};

// One lane per stack: its newest waiting record runs, then the lane looks again, until none waits. A record that arrives
// while the lane runs marks it to look once more, so none is left behind between its last look and its end.
export const createLanes = (book: RecordBook, run: RunDeps) => {
    const lanes = new Map<string, Promise<void>>();
    const pending = new Set<string>();
    // Handed to a computer by an earlier run of this backend, and not settled: ahead of anything that waits.
    const resumed = new Map<string, DeployRecord[]>();
    const state = { stopped: false };
    const drain = async (key: string): Promise<void> => {
        while (!state.stopped) {
            const open = resumed.get(key)?.shift();
            if (open !== undefined) {
                await executeRecord(book, run, open, true);
                continue;
            }
            const ofStack = (await book.store.all()).filter((record) => stackKey(record.repo, record.stack) === key);
            const next = ofStack.find((record) => record.outcome === "queued");
            if (next === undefined) {
                return;
            }
            for (const lost of ofStack.filter((record) => record.operation?.stands === "lost")) {
                // How the last one ended decides what this one would go back to.
                await settleLost(book, run, lost).catch((error: unknown) => book.logger.warn(`deploys: how ${lost.id} ended could not be asked: ${errorMessage(error)}`));
            }
            const claimed = await book.store.update(next.id, (record) => (record.outcome === "queued" ? { ...record, outcome: "running", startedAt: book.stamp(), ...begins(run) } : record));
            if (claimed?.outcome === "running" && claimed.id === next.id) {
                book.publish(claimed);
                await executeRecord(book, run, claimed);
            }
        }
    };
    const kick = (key: string): void => {
        pending.add(key);
        if (state.stopped || lanes.has(key)) {
            return;
        }
        const lane = (async () => {
            try {
                while (pending.has(key) && !state.stopped) {
                    pending.delete(key);
                    await drain(key);
                }
            } catch (error) {
                book.logger.warn(`deploys: a stack's lane stopped on an error: ${errorMessage(error)}`);
            } finally {
                lanes.delete(key);
            }
        })();
        lanes.set(key, lane);
    };
    // Nothing new starts; what runs now is waited for (its call to the daemon ends with the backend's lifetime).
    const stop = async (): Promise<void> => {
        state.stopped = true;
        await Promise.allSettled([...lanes.values()]);
    };
    // Asks after a deploy handed over before this start, in its stack's lane.
    const resume = (record: DeployRecord): void => {
        const key = stackKey(record.repo, record.stack);
        resumed.set(key, [...(resumed.get(key) ?? []), record]);
        kick(key);
    };
    return { kick, resume, stop };
};
