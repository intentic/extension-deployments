import { expect, test } from "vitest";
import type { DeployAlert, DeployOperation } from "./contract";
import { DeployRecordWireSchema } from "./deploysWire";
import { type Change, changesOf, type FeedWindow, newSince, recordBy } from "./changes";

// What changed across every computer in the window, in words, newest first, a run of one thing said once.

const HOUR = 3_600_000;
const now = Date.UTC(2026, 11, 16, 12);
const alert = (over: Partial<DeployAlert>): DeployAlert => ({
    id: `a`,
    type: `StackStateChange`,
    level: `critical`,
    resolved: false,
    ts: now - HOUR,
    resource: `shop`,
    to: `unhealthy`,
    ...over,
});
const record = (over: Record<string, unknown>) =>
    DeployRecordWireSchema.parse({
        id: `r`,
        repo: `shop`,
        stack: `shop`,
        device: `z440`,
        commit: `abcdef1234`,
        trigger: { kind: `manual` },
        outcome: `succeeded`,
        queuedAt: new Date(now - 2 * HOUR).toISOString(),
        endedAt: new Date(now - 2 * HOUR).toISOString(),
        ...over,
    });

const changes = (over: { window?: FeedWindow; alerts?: DeployAlert[]; operations?: DeployOperation[]; records?: ReturnType<typeof record>[] }): Change[] =>
    changesOf({
        now,
        window: over.window ?? `24h`,
        boards: [{ connection: `device:z440`, alerts: over.alerts ?? [], operations: over.operations ?? [] }],
        records: over.records ?? [],
        connectionOfDevice: (device) => `device:${device}`,
    });

test("an outage is two lines: when it broke, and when it came back after how long", () => {
    const list = changes({ alerts: [alert({ resolved: true, resolvedAt: now - HOUR / 2 })] });
    expect(list.map((change) => [change.kind, change.what, change.downFor])).toEqual([
        [`recovered`, `Back up`, HOUR / 2],
        [`broke`, `Went unhealthy`, undefined],
    ]);
});

test("an outage that opened before the window is the list's to say, not a change in it", () => {
    expect(changes({ window: `1h`, alerts: [alert({ ts: now - 3 * HOUR })] })).toEqual([]);
});

test("records and presses land newest first, each saying what, where and who", () => {
    const list = changes({
        operations: [
            { stack: `blog`, action: `restart`, startedAt: now - 10 * 60_000, finishedAt: now - 9 * 60_000, by: `agent` },
            { stack: `wiki`, action: `pull`, startedAt: now - 20 * 60_000, finishedAt: now - 19 * 60_000, error: `no space left on device` },
        ],
        records: [record({ trigger: { kind: `ci` } })],
    });
    expect(list.map(({ stack, kind, what, by, detail }) => ({ stack, kind, what, by, detail }))).toEqual([
        { stack: `blog`, kind: `pressed`, what: `Restarted`, by: `agent`, detail: undefined },
        { stack: `wiki`, kind: `failed`, what: `Update failed`, by: `person`, detail: `no space left on device` },
        { stack: `shop`, kind: `deployed`, what: `Deployed abcdef12`, by: `ci`, detail: undefined },
    ]);
    expect(list[2]?.connection).toBe(`device:z440`);
});

test("a CI retrying a broken deploy is one line, and does not swallow another stack's or a later day's", () => {
    const failed = (id: string, stack: string, ago: number, error: string) =>
        record({ id, stack, outcome: `failed`, trigger: { kind: `ci` }, error, queuedAt: new Date(now - ago).toISOString(), endedAt: new Date(now - ago).toISOString() });
    const list = changes({
        records: [failed(`a`, `shop`, HOUR, `newest`), failed(`b`, `blog`, 1.5 * HOUR, `other`), failed(`c`, `shop`, 2 * HOUR, `older`), failed(`d`, `shop`, 20 * HOUR, `yesterday`)],
    });
    expect(list.map(({ stack, what, times, detail }) => [stack, what, times, detail])).toEqual([
        [`shop`, `2 deploys failed`, 2, `newest`],
        [`blog`, `Deploy of abcdef12 failed`, 1, `other`],
        [`shop`, `Deploy of abcdef12 failed`, 1, `yesterday`],
    ]);
});

test("what is new is what happened after the reader last looked", () => {
    const list = changes({ alerts: [alert({ ts: now - HOUR }), alert({ id: `b`, resource: `blog`, ts: now - 3 * HOUR })] });
    expect(newSince(list, now - 2 * HOUR)).toBe(1);
    expect(newSince(list, undefined)).toBe(0);
});

test("who started a record: the engine's own triggers by kind, else who pressed", () => {
    expect(recordBy(record({ trigger: { kind: `registry` } }))).toBe(`images`);
    expect(recordBy(record({ trigger: { kind: `manual`, by: `agent` } }))).toBe(`agent`);
    expect(recordBy(record({ trigger: { kind: `rollback` } }))).toBe(`engine`);
    expect(recordBy(record({ trigger: { kind: `manual` } }))).toBe(`person`);
});

test("moments outside the window stay out of it", () => {
    expect(changes({ window: `1h`, records: [record({})] })).toEqual([]);
});
