import { expect, test } from "vitest";
import { linesOf, logLines, pickedText, pickLines } from "./logLines";

// A stack's log as lines: compose's container prefix tells one service's lines from another's, and a reader picks the
// ones worth handing to an agent.

const LOG = `api-1  | listening on 3000\nworker-1  | Error: connection refused\nplain line\n`;

test("compose prefixes become the line's service, and errors are marked", () => {
    const lines = logLines(LOG);
    expect(lines.map((line) => [line.service, line.text, line.error])).toEqual([
        [`api`, `listening on 3000`, false],
        [`worker`, `Error: connection refused`, true],
        [undefined, `plain line`, false],
    ]);
});

test("filtering by a service keeps its lines and the unprefixed ones", () => {
    expect(linesOf(logLines(LOG), `worker`).map((line) => line.index)).toEqual([1, 2]);
    expect(linesOf(logLines(LOG), undefined)).toHaveLength(3);
});

test("a press toggles one line; shift picks the run from the last press", () => {
    const one = pickLines(new Set(), 1, undefined, false);
    expect([...one]).toEqual([1]);
    expect([...pickLines(one, 1, 1, false)]).toEqual([]);
    expect([...pickLines(new Set([4]), 1, 4, true)].toSorted()).toEqual([1, 2, 3, 4]);
});

test("picked lines go to the agent in order, with their service", () => {
    expect(pickedText(logLines(LOG), new Set([2, 1]))).toBe(`worker | Error: connection refused\nplain line`);
});
