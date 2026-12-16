import type { DeployServiceState } from "../contract";

// A service's look, in one table: its segment on a plate's edge, its dot in the inspector, its word. Up is solid, a
// health check still deciding is faint, a breakage is red, a service that should run and does not is solid in the warning
// ink, a stack stopped on purpose is an outline in the line's, a finished one-off is a quiet grey.

export interface ServiceLook {
    readonly segment: string;
    readonly dot: string;
    readonly word: string;
}

export const SERVICE_LOOK: Record<DeployServiceState, ServiceLook> = {
    up: { segment: `bg-success/70`, dot: `bg-success`, word: `up` },
    starting: { segment: `bg-success/30`, dot: `bg-success/50`, word: `starting` },
    failing: { segment: `bg-danger`, dot: `bg-danger`, word: `failing` },
    down: { segment: `bg-warning`, dot: `bg-warning`, word: `down` },
    stopped: { segment: `border border-line-strong`, dot: `border border-line-strong`, word: `stopped` },
    done: { segment: `bg-line-strong/50`, dot: `bg-line-strong/50`, word: `finished` },
    unknown: { segment: `bg-line`, dot: `bg-line`, word: `unknown` },
};
