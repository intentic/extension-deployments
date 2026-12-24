import type { Disposable } from "@intentic/extension-api";
import { host } from "./host";

// The board's presses (an action on a resource, a link, an environment's deploy, rollback, promote or grant), kept as the
// sandbox's operations (`api.operations`) rather than the view's: a press outlives the view that made it, a second one on
// a row still busy is refused, in this window or another, and a refusal stays at its row until that row is pressed again,
// or is said as a receipt when nobody is on the board to read it. Keyed by connection and target (a stack's part), since
// one view shows several connections whose ids mean nothing to each other.

const SCOPE = `press`;
const keyOf = (connection: string, target: string): string => `${SCOPE}/${encodeURIComponent(connection)}/${encodeURIComponent(target)}`;

/** Call where the board sets up: while it stands, what a press ends in is read there and raises no receipt. */
export const watchPresses = (): Disposable => host().operations.watch(SCOPE);

/** Whether `target`'s row on `connection` has a press in flight. Reactive. */
export const isPressing = (connection: string, target: string): boolean => host().operations.at(keyOf(connection, target))?.state === `running`;

/** `target`'s refusal on `connection`, kept until it is pressed again. Reactive. */
export const pressFailure = (connection: string, target: string): string | undefined => {
    const failure = host().operations.at(keyOf(connection, target))?.failure;
    return failure?.detail ?? failure?.title;
};

export interface Press {
    // Present tense, for the receipt of a refusal nobody was there to read: "Restarting api".
    readonly what: string;
    // The sentence of that refusal: "Couldn't restart api".
    readonly failed: string;
    readonly work: () => Promise<unknown>;
}

/** Runs one press for the row `target`, or nothing while that row already has one in flight; over once the press is,
 *  however it went. Its end well is quiet: what it set going shows on the board itself. */
export const press = async (connection: string, target: string, { what, failed, work }: Press): Promise<void> => {
    await host().operations.start(keyOf(connection, target), {
        what,
        failed,
        quietWhen: () => true,
        record: {},
        task: async () => {
            await work();
        },
    });
};
