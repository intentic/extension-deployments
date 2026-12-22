import type { DeployAlert, DeployOperation } from "./contract";
import type { DeployRecordWire } from "./deploysWire";
import { recordTime, shortCommit } from "./environments";
import { incidentTone } from "./incidents";

// WHAT CHANGED, IN WORDS (2026-12-22): every deploy, failure, rollback, press and breakage in the window, newest first,
// each saying what happened, to which stack, who did it and why it failed. It was a tape of dots until then, one lane per
// stack: a quiet estate drew two lanes with one blob each, and nothing on it could be read without hovering it. A run of
// the same thing on one stack is one line ("3 deploys failed"), so a CI retrying a broken deploy does not bury the rest.
// Pure.

export type FeedWindow = `1h` | `24h` | `7d` | `30d`;
export const FEED_WINDOWS: readonly FeedWindow[] = [`1h`, `24h`, `7d`, `30d`];
const HOUR = 3_600_000;
export const WINDOW_MS: Record<FeedWindow, number> = { "1h": HOUR, "24h": 24 * HOUR, "7d": 7 * 24 * HOUR, "30d": 30 * 24 * HOUR };
export const windowOf = (value: string | undefined): FeedWindow => FEED_WINDOWS.find((window) => window === value) ?? `24h`;

/** What happened. */
export type ChangeKind = `deployed` | `failed` | `rolled-back` | `refused` | `running` | `pressed` | `broke` | `recovered`;
/** Who or what made it happen. */
export type ChangeBy = `agent` | `person` | `ci` | `images` | `after` | `secret` | `engine`;

export interface Change {
    readonly key: string;
    /** Epoch ms; of a run of the same thing, the newest. */
    readonly at: number;
    readonly kind: ChangeKind;
    readonly by: ChangeBy | undefined;
    readonly connection: string;
    readonly stack: string;
    /** What happened, in words: "Deployed 3f2a9c1", "3 deploys failed". */
    readonly what: string;
    /** The error, or the engine's own detail. */
    readonly detail: string | undefined;
    /** Ms it was down, on a recovery. */
    readonly downFor: number | undefined;
    /** How many of the same in a row this line stands for. */
    readonly times: number;
}

export const stackRef = (connection: string, stack: string): string => `${connection}|${stack}`;

const BY_TRIGGER: Readonly<Record<string, ChangeBy>> = { ci: `ci`, registry: `images`, after: `after`, "secret-change": `secret` };

/** Who started a record: the trigger's own kind for what the engine fires, else who pressed (`by`), else a person. */
export const recordBy = (record: DeployRecordWire): ChangeBy => {
    const fired = BY_TRIGGER[record.trigger.kind];
    if (fired !== undefined) {
        return fired;
    }
    if (record.trigger.by !== undefined) {
        return record.trigger.by;
    }
    // A rollback nobody asked for is the engine's own, after a failed deploy.
    return record.trigger.kind === `rollback` ? `engine` : `person`;
};

/** Reads after what happened: "Deployed 3f2a9c1 by hand", "Deploy of 3f2a9c1 failed after CI passed". */
export const BY_WORDS: Record<ChangeBy, string> = {
    agent: `by an agent`,
    person: `by hand`,
    ci: `after CI passed`,
    images: `for newer images`,
    after: `after another stack`,
    secret: `after a secret changed`,
    engine: `by itself`,
};

interface Said {
    readonly kind: ChangeKind;
    readonly what: string;
}

const RECORD_SAYS: Readonly<Partial<Record<DeployRecordWire[`outcome`], (commit: string) => Said>>> = {
    succeeded: (commit) => ({ kind: `deployed`, what: `Deployed ${commit}` }),
    failed: (commit) => ({ kind: `failed`, what: `Deploy of ${commit} failed` }),
    "rolled-back": (commit) => ({ kind: `rolled-back`, what: `Deploy of ${commit} failed, rolled back` }),
    refused: (commit) => ({ kind: `refused`, what: `Deploy of ${commit} refused` }),
    queued: (commit) => ({ kind: `running`, what: `Deploy of ${commit} queued` }),
    running: (commit) => ({ kind: `running`, what: `Deploying ${commit}` }),
};

/** A run of the same thing on one stack, said once. */
const RUN_SAYS: Readonly<Partial<Record<ChangeKind, (times: number) => string>>> = {
    deployed: (times) => `Deployed ${times} times`,
    failed: (times) => `${times} deploys failed`,
    "rolled-back": (times) => `${times} deploys failed, rolled back`,
    refused: (times) => `${times} deploys refused`,
};

const PRESS_SAYS: Readonly<Record<string, { readonly done: string; readonly noun: string }>> = {
    deploy: { done: `Deployed`, noun: `Deploy` },
    restart: { done: `Restarted`, noun: `Restart` },
    start: { done: `Started`, noun: `Start` },
    up: { done: `Started`, noun: `Start` },
    stop: { done: `Stopped`, noun: `Stop` },
    pull: { done: `Updated its images`, noun: `Update` },
};

type Raw = Omit<Change, `key` | `times`>;

const recordChange = (record: DeployRecordWire, connection: string): Raw | undefined => {
    const at = recordTime(record);
    const said = RECORD_SAYS[record.outcome]?.(shortCommit(record.commit));
    return at === undefined || said === undefined
        ? undefined
        : { at, ...said, by: recordBy(record), connection, stack: record.stack, detail: record.error, downFor: undefined };
};

const operationChange = (operation: DeployOperation, connection: string): Raw => {
    const says = PRESS_SAYS[operation.action] ?? { done: operation.action, noun: operation.action };
    const commit = operation.commit === undefined ? `` : ` ${shortCommit(operation.commit)}`;
    const what =
        operation.error !== undefined ? `${says.noun} failed` : operation.finishedAt === undefined ? `${says.noun} running` : `${says.done}${commit}`;
    const kind: ChangeKind =
        operation.error !== undefined ? `failed` : operation.finishedAt === undefined ? `running` : operation.action === `deploy` ? `deployed` : `pressed`;
    return { at: operation.startedAt, kind, what, by: operation.by ?? `person`, connection, stack: operation.stack, detail: operation.error, downFor: undefined };
};

const alertChanges = (alert: DeployAlert, connection: string): Raw[] => {
    if (alert.resource === undefined || incidentTone(alert) !== `danger`) {
        return [];
    }
    const about = { by: undefined, connection, stack: alert.resource, detail: undefined };
    const went = alert.to === undefined ? `Went unhealthy` : alert.to === `exited` ? `Went down` : `Went ${alert.to}`;
    const closed = alert.resolvedAt;
    return [
        { ...about, at: alert.ts, kind: `broke`, what: went, downFor: undefined },
        ...(closed === undefined ? [] : [{ ...about, at: closed, kind: `recovered` as const, what: `Back up`, downFor: Math.max(0, closed - alert.ts) }]),
    ];
};

// Failures hours apart are separate news; a CI job retrying is one.
const RUN_GAP = 6 * HOUR;

/** Everything that happened in `[now - window, now]`, newest first, a run of one thing on one stack as one line. */
export const changesOf = (input: {
    readonly now: number;
    readonly window: FeedWindow;
    /** Each connection's alert log and its operations. */
    readonly boards: readonly { readonly connection: string; readonly alerts: readonly DeployAlert[]; readonly operations: readonly DeployOperation[] }[];
    /** Managed deploy records in the window, and the device connection each one's computer is. */
    readonly records: readonly DeployRecordWire[];
    readonly connectionOfDevice: (device: string) => string;
}): Change[] => {
    const from = input.now - WINDOW_MS[input.window];
    const raw = [
        ...input.boards.flatMap(({ connection, alerts, operations }) => [
            ...alerts.flatMap((alert) => alertChanges(alert, connection)),
            ...operations.map((operation) => operationChange(operation, connection)),
        ]),
        ...input.records.flatMap((record) => recordChange(record, input.connectionOfDevice(record.device)) ?? []),
    ]
        .filter((change) => change.at >= from && change.at <= input.now)
        .toSorted((a, b) => b.at - a.at);
    const list: Change[] = [];
    // The line each stack's last change went to, and the moment the run on it last reached back to.
    const open = new Map<string, { index: number; reached: number }>();
    for (const change of raw) {
        const ref = stackRef(change.connection, change.stack);
        const held = open.get(ref);
        const line = held === undefined ? undefined : list[held.index];
        const says = RUN_SAYS[change.kind];
        if (held !== undefined && line !== undefined && says !== undefined && line.kind === change.kind && line.by === change.by && held.reached - change.at <= RUN_GAP) {
            const times = line.times + 1;
            list[held.index] = { ...line, times, what: says(times) };
            held.reached = change.at;
            continue;
        }
        open.set(ref, { index: list.length, reached: change.at });
        list.push({ ...change, key: `${ref}|${change.at}|${change.kind}`, times: 1 });
    }
    return list;
};

/** How many of these happened since the reader last looked: the line the feed draws goes after them. */
export const newSince = (changes: readonly Change[], seenAt: number | undefined): number =>
    seenAt === undefined ? 0 : changes.filter((change) => change.at > seenAt).length;
