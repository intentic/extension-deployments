import type { DeployServiceState } from "../contract";
import type { MarkLook } from "./marks";

// A service's look, in one table: the mark on its corner and its word. Up is a point, a health check still deciding turns,
// a service that is broken or should run and does not is red (its stack is red because of it, so amber under a red name read
// as two verdicts), one stopped on purpose is an outline, a finished one-off a quiet grey.
export const SERVICE_LOOK: Record<DeployServiceState, MarkLook> = {
    up: { kind: `up`, word: `up` },
    starting: { kind: `busy`, word: `starting` },
    failing: { kind: `danger`, word: `failing` },
    down: { kind: `danger`, word: `down` },
    stopped: { kind: `off`, word: `stopped` },
    done: { kind: `unknown`, word: `finished` },
    unknown: { kind: `unknown`, word: `unknown` },
};
