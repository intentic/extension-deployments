import { errorMessage } from "@intentic/base/errors";
import { sandboxScopeGuard, sandboxShallowRef } from "@intentic/extension-api";

// The board's presses (an action on a resource, a fix, a link, an environment's deploy, rollback, promote or grant),
// held by the module rather than the view. A press outlives the view that made it: the reader leaves while Komodo or the
// engine is still answering, and when the busy row and the refusal lived in the view, the refusal was said to a view
// that was gone and the row came back idle, offering the same press again (a second rollback, a second agent). Here a
// row stays busy while its press is in flight for whichever view is mounted, a second press on it is refused, and a
// refusal stays at its row until that row is pressed again. Keyed by connection and target (resource id, incident id,
// repo, environment), since one view switches between connections whose ids mean nothing to each other; sandbox-scoped,
// so a switch takes them off the next sandbox's board.

const pressing = sandboxShallowRef<ReadonlySet<string>>(() => new Set());
const failures = sandboxShallowRef<ReadonlyMap<string, string>>(() => new Map());

const keyOf = (connection: string, target: string): string => JSON.stringify([connection, target]);

// Whether `target`'s row on `connection` has a press in flight. Reactive.
export const isPressing = (connection: string, target: string): boolean => pressing.value.has(keyOf(connection, target));

// `target`'s refusal on `connection`, kept until it is pressed again. Reactive.
export const pressFailure = (connection: string, target: string): string | undefined => failures.value.get(keyOf(connection, target));

const setFailure = (key: string, failure: string | undefined): void => {
    const next = new Map(failures.value);
    if (failure === undefined) {
        next.delete(key);
    } else {
        next.set(key, failure);
    }
    failures.value = next;
};

const setPressing = (key: string, on: boolean): void => {
    const next = new Set(pressing.value);
    if (on) {
        next.add(key);
    } else {
        next.delete(key);
    }
    pressing.value = next;
};

// Runs `work` for the row `busy` names on `connection`, its refusal kept under `failure` (the row itself, or the
// incident above it that asked for the fix). Answers false, running nothing, while that row already has a press in
// flight; true once the press is over, however it went.
export const press = async (
    connection: string,
    keys: { readonly busy: string; readonly failure: string },
    work: () => Promise<unknown>,
): Promise<boolean> => {
    const busy = keyOf(connection, keys.busy);
    const failure = keyOf(connection, keys.failure);
    if (pressing.value.has(busy)) {
        return false;
    }
    const sameSandbox = sandboxScopeGuard();
    setPressing(busy, true);
    setFailure(failure, undefined);
    try {
        await work();
    } catch (cause) {
        if (sameSandbox()) {
            setFailure(failure, errorMessage(cause));
        }
    } finally {
        if (sameSandbox()) {
            setPressing(busy, false);
        }
    }
    return true;
};
