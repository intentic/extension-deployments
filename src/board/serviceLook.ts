import type { DeployServiceState } from "../contract";

// A service's look, in one table: its dot and its word, on the list and in the inspector alike. Up is solid, a health
// check still deciding is faint, a service that is broken or should run and does not is red (its stack is red because of
// it, so an amber dot under a red name read as two verdicts), one stopped on purpose is an outline, a finished one-off a
// quiet grey.

export interface ServiceLook {
    readonly dot: string;
    readonly word: string;
}

export const SERVICE_LOOK: Record<DeployServiceState, ServiceLook> = {
    up: { dot: `bg-success`, word: `up` },
    starting: { dot: `bg-success/50`, word: `starting` },
    failing: { dot: `bg-danger`, word: `failing` },
    down: { dot: `bg-danger`, word: `down` },
    stopped: { dot: `border border-subtle`, word: `stopped` },
    done: { dot: `bg-line-strong/50`, word: `finished` },
    unknown: { dot: `bg-line`, word: `unknown` },
};
