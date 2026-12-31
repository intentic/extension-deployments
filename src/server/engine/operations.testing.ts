import type { DeviceRowWire, ManagedDeployInputWire } from "../../deploysWire.js";
import { type DaemonCall, DIGESTS, deployedAnswer, ROG } from "./engine.testing.js";
import type { StackSpecInput } from "./manifest.js";

// WHAT THE SUITES OF DEPLOYS HANDED OVER WHOLE STAND ON (operations.ts): a computer that takes them, behind the fake daemon.

// ROG, with an agent that carries deploys out by itself.
export const OPERATED: DeviceRowWire = { ...ROG, facts: { features: [...(ROG.facts?.features ?? []), "stacks-operations"] } };
export const PACE = { pauseMs: 1, pauseMaxMs: 5, patienceMs: 3_000 };
export const stackAt = (seconds: number): StackSpecInput => ({ name: "web", device: "rog", onFailure: "rollback", env: { TAG: "{{deploy:sha8}}" }, health: { timeoutSeconds: seconds }, hooks: { preDeploy: `migrate ${seconds}` } });

export type Body = ManagedDeployInputWire;
interface Held {
    readonly commit: string;
    readonly input: Body;
    // How many of its steps are behind it.
    at: number;
}
export type Step = Readonly<Record<string, unknown>>;
export const UP: readonly Step[] = [{ state: "running" }, { state: "running" }, { state: "succeeded" }];
export const WENT_BACK = { ok: true, output: "back up", digests: DIGESTS, envDigest: "b".repeat(64), healthySeconds: 3 };
export const BACK: readonly Step[] = [{ state: "running" }, { state: "going-back", error: "web is unhealthy" }, { state: "failed", error: "web is unhealthy", back: WENT_BACK }];
export const STAYS: readonly Step[] = [{ state: "running" }, { state: "failed", error: "web is unhealthy" }];

// The computer behind the daemon: it holds what it was handed, goes a step further each time it is asked, whoever asks and
// whether or not anybody hears the answer, and lets go of what was collected. `steps` are a commit's, or its rollback's.
export const computer = (steps: (commit: string, input: Body) => readonly Step[]) => {
    const held = new Map<string, Held>();
    const begun: { readonly commit: string; readonly input: Body }[] = [];
    const collected: string[] = [];
    const driven: Body[] = [];
    // Makes the next answer of the kind go missing, or something else be said instead of it.
    const instead: { next?: ((ask: string) => Response | undefined) | undefined } = {};
    const answer = (call: DaemonCall): Response => {
        const { operation, ...input } = call.body as Body;
        if (operation === undefined) {
            driven.push(input);
            return deployedAnswer(call);
        }
        const other = instead.next?.(operation.ask);
        if (other !== undefined) {
            return other;
        }
        const said = (state: Step): Response => deployedAnswer(call, { operation: { id: operation.id, ...state } });
        if (operation.ask === "collect") {
            collected.push(operation.id);
            held.delete(operation.id);
            return said({ state: "collected" });
        }
        let one = held.get(operation.id);
        if (one === undefined) {
            if (operation.ask === "follow") {
                return said({ state: "unknown" });
            }
            one = { commit: input.commit, input: { ...input, operation }, at: 0 };
            held.set(operation.id, one);
            begun.push(one);
        }
        const all = steps(one.commit, one.input);
        const step = all[Math.min(one.at, all.length - 1)] ?? {};
        one.at += 1;
        return said(step);
    };
    return { answer, held, begun, collected, driven, instead };
};
