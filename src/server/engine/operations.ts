import { errorMessage } from "@intentic/base/errors";
import type { ManagedDeployInputWire, ManagedDeployResultWire, OperationBackWire } from "../../deploysWire.js";
import type { DeploysDaemon, ManagedOutcome } from "./daemon.js";

/* A DEPLOY HANDED TO THE COMPUTER WHOLE (2026-12-31). The computer's agent takes the deploy, what to go back to and a time
   limit, writes it down, and finishes or undoes it by itself whatever becomes of this backend, the daemon or the link. The
   operation's id is the deploy record's, so this backend asks for it by that after any restart, and never starts it twice:
   beginning an id the computer has joins it.

   Only a computer whose agent advertises `stacks-operations` is handed one; any other, and a sandbox that does not know
   operations, is deployed to as before (run.ts), which is also what everything does while the switch is off. */

/** THE SWITCH, on since 2027-01-01: the sandbox's and the agent's halves are both in every release from 1.499.0. Off again,
    every deploy is driven from here as before, and what was handed over meanwhile is still asked for and settled. */
export const HANDS_OVER = true;

// How long the computer may take over one deploy before it has failed, which goes back or stays as `onFailure` says: a hook
// that downloads an image of several gigabytes took twelve minutes (2026-12-29). Nothing is held open for it, so it is not bound by how long one call may take, which is
// where the sandbox's own fourteen minutes come from.
export const LIMIT_SECONDS = 30 * 60;

export const DEVICE_FEATURE_STACKS_OPERATIONS = "stacks-operations";

export interface Pace {
    // Between two asks that could not be answered, and at most.
    readonly pauseMs: number;
    readonly pauseMaxMs: number;
    // How long an operation is asked after before it is written down as lost: its own time limit, going back, and an hour for
    // a computer that is away. It is asked for once more before the stack's next deploy, and at the next start.
    readonly patienceMs: number;
}
export const PACE: Pace = { pauseMs: 2_000, pauseMaxMs: 60_000, patienceMs: 105 * 60_000 };

// Handed over again after the computer said it never had it: the link dropped under the hand-over, or the agent stopped
// before it had changed anything.
const STARTS_MAX = 3;

export type Stood =
    // Over on the computer: `result.operation` says how.
    | { readonly kind: "over"; readonly result: ManagedDeployResultWire }
    // Deployed to as before: the computer or the sandbox takes no operations. The outcome is a deploy's own.
    | { readonly kind: "driven"; readonly outcome: ManagedOutcome }
    // The computer has none by that id, so nothing of it happened there.
    | { readonly kind: "never"; readonly error?: string | undefined }
    // Not answered in all the time it was asked for: it may have run, and may be running.
    | { readonly kind: "lost"; readonly error: string }
    // This backend is stopping: the record stays as it is, and the next start asks for the operation by its id.
    | { readonly kind: "interrupted" };

export interface OperateDeps {
    readonly daemon: Pick<DeploysDaemon, "deployManaged">;
    readonly lifetime?: AbortSignal | undefined;
    readonly pace: Pace;
    readonly now: () => number;
    readonly log: (message: string) => void;
}

export interface Handed {
    // The connection key of the computer, the stack there, and the operation: the deploy record's id.
    readonly device: string;
    readonly stack: string;
    readonly id: string;
    readonly input: ManagedDeployInputWire;
    readonly back?: OperationBackWire | undefined;
    // Told once the computer has it, before it is driven from here instead, and once it has begun to go back.
    readonly taken: () => void;
    readonly driven: () => Promise<void>;
    readonly goingBack: (result: ManagedDeployResultWire) => Promise<void>;
}

// Settles after `ms`, or as soon as the backend stops.
const paused = (ms: number, lifetime: AbortSignal | undefined): Promise<void> =>
    new Promise((resolve) => {
        const done = (): void => {
            clearTimeout(timer);
            lifetime?.removeEventListener("abort", done);
            resolve();
        };
        const timer = setTimeout(done, ms);
        lifetime?.addEventListener("abort", done, { once: true });
    });

const isOver = (state: string): boolean => state === "succeeded" || state === "failed";

/** The operation, from handing it over (`start`) or from wherever it stands (`follow`) to its end. `patienceMs` of 0 asks
    once. */
export const operate = async (deps: OperateDeps, handed: Handed, first: "start" | "follow", patienceMs = deps.pace.patienceMs): Promise<Stood> => {
    const { device, stack, id, input } = handed;
    const until = deps.now() + patienceMs;
    let ask = first;
    let starts = 0;
    // Whether the computer may hold it: a refusal means "nothing happened" only while it cannot.
    let mayHold = first === "follow";
    let pause = deps.pace.pauseMs;
    let last = "The sandbox did not say how the deploy stands on the computer.";
    for (;;) {
        starts += ask === "start" ? 1 : 0;
        const operation = { id, ask, ...(ask === "start" ? { limitSeconds: LIMIT_SECONDS } : {}), ...(ask === "start" && handed.back !== undefined ? { back: handed.back } : {}) };
        const askedAt = deps.now();
        const outcome = await deps.daemon.deployManaged(device, stack, { ...input, operation }, deps.lifetime);
        if (deps.lifetime?.aborted === true && outcome.kind !== "deployed") {
            return { kind: "interrupted" };
        }
        if (outcome.kind === "deployed") {
            const { result } = outcome;
            const stands = result.operation;
            if (stands === undefined) {
                return { kind: "driven", outcome };
            }
            if (isOver(stands.state)) {
                handed.taken();
                return { kind: "over", result };
            }
            if (stands.state === "unknown") {
                if (first === "follow" || starts >= STARTS_MAX) {
                    return { kind: "never", error: mayHold && first === "start" ? last : undefined };
                }
                ask = "start";
                mayHold = false;
                continue;
            }
            handed.taken();
            if (stands.state === "going-back") {
                await handed.goingBack(result);
            }
            ask = "follow";
            mayHold = true;
            pause = deps.pace.pauseMs;
            if (deps.now() >= until) {
                return { kind: "lost", error: last };
            }
            // Each of these waited its minute at the daemon; one that did not is not asked for again at once.
            await paused(Math.max(0, pause - (deps.now() - askedAt)), deps.lifetime);
            if (deps.lifetime?.aborted === true) {
                return { kind: "interrupted" };
            }
            continue;
        }
        if (outcome.kind === "machine" || (outcome.kind === "refused" && !mayHold)) {
            if (outcome.kind === "refused" && outcome.status === 400 && starts === 1) {
                // A sandbox from before operations refuses the field. A 400 for any other reason is given again, by its own words.
                deps.log(`deploys: ${stack} on ${device} is driven from here, as before: this sandbox hands no deploy over (${outcome.error.split("\n")[0]?.slice(0, 200) ?? ""})`);
                await handed.driven();
                return { kind: "driven", outcome: await deps.daemon.deployManaged(device, stack, input, deps.lifetime) };
            }
            return { kind: "driven", outcome };
        }
        // No answer, or one that says nothing of the operation (the computer is offline, the sandbox restarting).
        last = outcome.error;
        if (outcome.kind === "refused" && outcome.status === 400) {
            // A sandbox put back to a release from before operations: it will not learn to answer.
            return { kind: "lost", error: last };
        }
        mayHold = true;
        ask = "follow";
        if (deps.now() + pause > until) {
            return { kind: "lost", error: last };
        }
        await paused(pause, deps.lifetime);
        if (deps.lifetime?.aborted === true) {
            return { kind: "interrupted" };
        }
        pause = Math.min(pause * 2, deps.pace.pauseMaxMs);
    }
};

/** Tells the computer its answer was kept, so it can forget it. One that does not hear it forgets by itself, after months. */
export const collect = async (deps: OperateDeps, { device, stack, id, input }: Pick<Handed, "device" | "stack" | "id" | "input">): Promise<void> => {
    try {
        const outcome = await deps.daemon.deployManaged(device, stack, { ...input, operation: { id, ask: "collect" } }, deps.lifetime);
        if (outcome.kind !== "deployed" && deps.lifetime?.aborted !== true) {
            deps.log(`deploys: ${id} on ${device} was not let go of there: ${outcome.error.split("\n")[0]?.slice(0, 200) ?? ""}`);
        }
    } catch (error) {
        deps.log(`deploys: ${id} on ${device} was not let go of there: ${errorMessage(error)}`);
    }
};
