import { expect, test } from "vitest";
import type { DeployAlert, DeployOperation } from "./contract";
import { DeployRecordWireSchema } from "./deploysWire";
import { along, recordBy, tapeOf, ticksOf } from "./tape";

// The tape: what changed across every computer in the window, one lane per stack that moved, who did it on each mark.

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

test("an outage draws as a span with a mark where it broke and where it came back", () => {
    const tape = tapeOf({
        now,
        window: `24h`,
        boards: [{ connection: `device:z440`, alerts: [alert({ resolved: true, resolvedAt: now - HOUR / 2 })], operations: [] }],
        records: [],
        connectionOfDevice: (device) => `device:${device}`,
    });
    const lane = tape.lanes[0];
    expect(lane?.spans).toEqual([{ from: now - HOUR, to: now - HOUR / 2 }]);
    expect(lane?.marks.map((mark) => mark.kind)).toEqual([`broke`, `recovered`]);
});

test("an outage still open runs to now, and one opened before the window starts at its edge", () => {
    const tape = tapeOf({
        now,
        window: `1h`,
        boards: [{ connection: `device:z440`, alerts: [alert({ ts: now - 3 * HOUR })], operations: [] }],
        records: [],
        connectionOfDevice: (device) => `device:${device}`,
    });
    expect(tape.lanes[0]?.spans).toEqual([{ from: now - HOUR, to: now }]);
    // It broke before the window: the span shows, the mark does not.
    expect(tape.lanes[0]?.marks).toEqual([]);
});

test("records and presses land on their stack's lane, newest lane first, each saying who", () => {
    const operation: DeployOperation = { stack: `blog`, action: `restart`, startedAt: now - 10 * 60_000, by: `agent` };
    const tape = tapeOf({
        now,
        window: `24h`,
        boards: [{ connection: `device:z440`, alerts: [], operations: [operation] }],
        records: [record({ trigger: { kind: `ci` } })],
        connectionOfDevice: (device) => `device:${device}`,
    });
    expect(tape.lanes.map((lane) => lane.stack)).toEqual([`blog`, `shop`]);
    expect(tape.lanes[0]?.marks[0]).toMatchObject({ kind: `pressed`, by: `agent` });
    expect(tape.lanes[1]?.marks[0]).toMatchObject({ kind: `deployed`, by: `ci` });
    expect(tape.lanes[1]?.connection).toBe(`device:z440`);
});

test("who started a record: the engine's own triggers by kind, else who pressed", () => {
    expect(recordBy(record({ trigger: { kind: `registry` } }))).toBe(`images`);
    expect(recordBy(record({ trigger: { kind: `manual`, by: `agent` } }))).toBe(`agent`);
    expect(recordBy(record({ trigger: { kind: `rollback` } }))).toBe(`engine`);
    expect(recordBy(record({ trigger: { kind: `manual` } }))).toBe(`person`);
});

test("moments outside the window stay off the tape", () => {
    const tape = tapeOf({
        now,
        window: `1h`,
        boards: [{ connection: `device:z440`, alerts: [], operations: [] }],
        records: [record({})],
        connectionOfDevice: (device) => `device:${device}`,
    });
    expect(tape.lanes).toEqual([]);
});

test("positions and ticks along the tape", () => {
    const span = { from: now - 24 * HOUR, to: now };
    expect(along(span, now - 12 * HOUR)).toBe(0.5);
    expect(along(span, now - 48 * HOUR)).toBe(0);
    expect(ticksOf(span, `24h`)).toHaveLength(4);
    expect(ticksOf(span, `24h`).every((tick) => tick % (6 * HOUR) === 0)).toBe(true);
});
