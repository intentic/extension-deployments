import type { DeployAlert, DeployOperation } from "./contract";
import type { DeployRecordWire } from "./deploysWire";
import { recordTime, shortCommit } from "./environments";
import { incidentTone } from "./incidents";

// WHAT CHANGED, AS A TAPE (2026-12-16): one lane per stack that moved in the window, its health drawn along it (red where
// an incident was open) and a mark at each deploy, failure, rollback, press and breakage, with who did it. The board's
// history used to be a per-stack list a drawer away, so "what happened while I was away?" had no answer. Pure.

export type TapeWindow = `1h` | `24h` | `7d` | `30d`;
export const TAPE_WINDOWS: readonly TapeWindow[] = [`1h`, `24h`, `7d`, `30d`];
const HOUR = 3_600_000;
export const WINDOW_MS: Record<TapeWindow, number> = { "1h": HOUR, "24h": 24 * HOUR, "7d": 7 * 24 * HOUR, "30d": 30 * 24 * HOUR };
export const windowOf = (value: string | undefined): TapeWindow => TAPE_WINDOWS.find((window) => window === value) ?? `24h`;

/** What a mark says happened. */
export type MarkKind = `deployed` | `failed` | `rolled-back` | `refused` | `deploying` | `pressed` | `broke` | `recovered`;
/** Who or what made it happen. */
export type MarkBy = `agent` | `person` | `ci` | `images` | `after` | `secret` | `engine`;

export interface TapeMark {
    readonly at: number;
    readonly kind: MarkKind;
    readonly by: MarkBy | undefined;
    /** One line: "Deployed 3f2a9c1 · CI". */
    readonly title: string;
    /** The error, the engine's detail. */
    readonly detail: string | undefined;
}

/** A stretch of the lane when something was wrong. */
export interface TapeSpan {
    readonly from: number;
    readonly to: number;
}

export interface TapeLane {
    /** `<connection>|<stack name>`. */
    readonly key: string;
    readonly connection: string;
    readonly stack: string;
    readonly marks: readonly TapeMark[];
    readonly spans: readonly TapeSpan[];
    readonly last: number;
}

export interface Tape {
    readonly from: number;
    readonly to: number;
    readonly lanes: readonly TapeLane[];
}

export const laneKey = (connection: string, stack: string): string => `${connection}|${stack}`;

const BY_TRIGGER: Readonly<Record<string, MarkBy>> = { ci: `ci`, registry: `images`, after: `after`, "secret-change": `secret` };

/** Who started a record: the trigger's own kind for what the engine fires, else who pressed (`by`), else a person. */
export const recordBy = (record: DeployRecordWire): MarkBy => {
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

export const BY_WORDS: Record<MarkBy, string> = {
    agent: `by an agent`,
    person: `by hand`,
    ci: `CI passed`,
    images: `newer images`,
    after: `after another stack`,
    secret: `a secret changed`,
    engine: `by itself`,
};

const recordMark = (record: DeployRecordWire): TapeMark | undefined => {
    const at = recordTime(record);
    if (at === undefined) {
        return undefined;
    }
    const commit = shortCommit(record.commit);
    const by = recordBy(record);
    const kind: MarkKind | undefined =
        record.outcome === `succeeded`
            ? `deployed`
            : record.outcome === `failed`
              ? `failed`
              : record.outcome === `rolled-back`
                ? `rolled-back`
                : record.outcome === `refused`
                  ? `refused`
                  : record.outcome === `queued` || record.outcome === `running`
                    ? `deploying`
                    : undefined;
    if (kind === undefined) {
        return undefined;
    }
    const verb = { deployed: `Deployed`, failed: `Deploy failed`, "rolled-back": `Rolled back`, refused: `Deploy refused`, deploying: `Deploying` }[
        kind as `deployed` | `failed` | `rolled-back` | `refused` | `deploying`
    ];
    return { at, kind, by, title: `${verb} ${commit} · ${BY_WORDS[by]}`, detail: record.error ?? record.trigger.detail };
};

const operationMark = (operation: DeployOperation): TapeMark => ({
    at: operation.startedAt,
    kind: operation.error === undefined ? (operation.action === `deploy` ? `deployed` : `pressed`) : `failed`,
    by: operation.by ?? `person`,
    title: `${
        operation.action === `deploy`
            ? `Deployed${operation.commit === undefined ? `` : ` ${shortCommit(operation.commit)}`}${operation.repo === undefined ? `` : ` from ${operation.repo}`}`
            : `${operation.action.charAt(0).toUpperCase()}${operation.action.slice(1)} pressed here`
    } · ${BY_WORDS[operation.by ?? `person`]}`,
    detail: operation.error,
});

/** The tape over `[now - window, now]`: every lane that moved in it, newest first. */
export const tapeOf = (input: {
    readonly now: number;
    readonly window: TapeWindow;
    /** Each connection's alert log and its operations. */
    readonly boards: readonly { readonly connection: string; readonly alerts: readonly DeployAlert[]; readonly operations: readonly DeployOperation[] }[];
    /** Managed deploy records in the window, and the device connection each one's computer is. */
    readonly records: readonly DeployRecordWire[];
    readonly connectionOfDevice: (device: string) => string;
}): Tape => {
    const from = input.now - WINDOW_MS[input.window];
    const lanes = new Map<string, { connection: string; stack: string; marks: TapeMark[]; spans: TapeSpan[] }>();
    const lane = (connection: string, stack: string) => {
        const key = laneKey(connection, stack);
        const known = lanes.get(key);
        if (known !== undefined) {
            return known;
        }
        const made = { connection, stack, marks: [] as TapeMark[], spans: [] as TapeSpan[] };
        lanes.set(key, made);
        return made;
    };
    const inWindow = (at: number): boolean => at >= from && at <= input.now;
    for (const board of input.boards) {
        for (const alert of board.alerts) {
            if (alert.resource === undefined || incidentTone(alert) !== `danger`) {
                continue;
            }
            const closed = alert.resolvedAt;
            const end = alert.resolved ? closed : input.now;
            // A stretch that overlaps the window draws, even when it opened before it.
            if (end !== undefined && end >= from && alert.ts <= input.now) {
                lane(board.connection, alert.resource).spans.push({ from: Math.max(alert.ts, from), to: Math.min(end, input.now) });
            }
            if (inWindow(alert.ts)) {
                lane(board.connection, alert.resource).marks.push({
                    at: alert.ts,
                    kind: `broke`,
                    by: undefined,
                    title: alert.to === undefined ? `Went unhealthy` : alert.to === `exited` ? `Went down` : `Went ${alert.to}`,
                    detail: undefined,
                });
            }
            if (closed !== undefined && inWindow(closed)) {
                lane(board.connection, alert.resource).marks.push({ at: closed, kind: `recovered`, by: undefined, title: `Back up`, detail: undefined });
            }
        }
        for (const operation of board.operations) {
            if (inWindow(operation.startedAt)) {
                lane(board.connection, operation.stack).marks.push(operationMark(operation));
            }
        }
    }
    for (const record of input.records) {
        const mark = recordMark(record);
        if (mark !== undefined && inWindow(mark.at)) {
            lane(input.connectionOfDevice(record.device), record.stack).marks.push(mark);
        }
    }
    return {
        from,
        to: input.now,
        lanes: [...lanes.entries()]
            .map(([key, entry]) => {
                const marks = entry.marks.toSorted((a, b) => a.at - b.at);
                const last = Math.max(marks.at(-1)?.at ?? 0, ...entry.spans.map((span) => span.from));
                return { key, connection: entry.connection, stack: entry.stack, marks, spans: entry.spans, last };
            })
            .toSorted((a, b) => b.last - a.last || a.stack.localeCompare(b.stack)),
    };
};

/** Where a moment sits along the tape, 0 to 1. */
export const along = (tape: Pick<Tape, `from` | `to`>, at: number): number =>
    tape.to <= tape.from ? 1 : Math.min(1, Math.max(0, (at - tape.from) / (tape.to - tape.from)));

/** The tape's ticks: four or five moments that read as round ones for the window. */
export const ticksOf = (tape: Pick<Tape, `from` | `to`>, window: TapeWindow): number[] => {
    const step = { "1h": 15 * 60_000, "24h": 6 * HOUR, "7d": 24 * HOUR * 2, "30d": 7 * 24 * HOUR }[window];
    const first = Math.ceil(tape.from / step) * step;
    const ticks: number[] = [];
    for (let at = first; at < tape.to; at += step) {
        ticks.push(at);
    }
    return ticks;
};
