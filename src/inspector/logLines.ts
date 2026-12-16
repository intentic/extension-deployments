// A stack's log as lines a reader can filter by service and pick: `docker compose logs` prefixes each line with its
// container (`api-1  | …`), which is what tells one service's lines from another's. Pure.

export interface LogLine {
    readonly index: number;
    /** The compose service the line came from, when its prefix says. */
    readonly service: string | undefined;
    readonly text: string;
    /** Reads as an error: worth its ink. */
    readonly error: boolean;
}

const PREFIX = /^([A-Za-z0-9][A-Za-z0-9_.-]*?)(?:[-_]\d+)?\s+\|\s?(.*)$/u;
const ERROR = /\b(?:error|err|fatal|panic|exception|traceback|failed|refused)\b/iu;

export const logLines = (text: string): LogLine[] =>
    text
        .replace(/\r\n?/gu, `\n`)
        .split(`\n`)
        .filter((line, index, all) => !(index === all.length - 1 && line === ``))
        .map((line, index) => {
            const matched = PREFIX.exec(line);
            const body = matched?.[2] ?? line;
            return { index, service: matched?.[1], text: body, error: ERROR.test(body) };
        });

/** The lines a service wrote, or every line when none is picked. */
export const linesOf = (lines: readonly LogLine[], service: string | undefined): LogLine[] =>
    service === undefined ? [...lines] : lines.filter((line) => line.service === undefined || line.service === service);

/** A press on a line: on its own it toggles; with shift it picks the run from the last press to it. */
export const pickLines = (picked: ReadonlySet<number>, index: number, anchor: number | undefined, range: boolean): Set<number> => {
    const next = new Set(picked);
    if (range && anchor !== undefined) {
        const [from, to] = anchor < index ? [anchor, index] : [index, anchor];
        for (let at = from; at <= to; at++) {
            next.add(at);
        }
        return next;
    }
    if (next.has(index)) {
        next.delete(index);
    } else {
        next.add(index);
    }
    return next;
};

/** The picked lines as the agent is handed them, in order, with their service. */
export const pickedText = (lines: readonly LogLine[], picked: ReadonlySet<number>): string =>
    lines
        .filter((line) => picked.has(line.index))
        .map((line) => (line.service === undefined ? line.text : `${line.service} | ${line.text}`))
        .join(`\n`);
