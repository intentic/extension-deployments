import { type IconName, type Tone, toneInk } from "@intentic/extension-ui";
import type { DeployState } from "./contract";
import type { DeployOutcomeWire } from "./deploysWire";

// Every state's look, in one table, named by the kit's own tones (toneInk), so a deployment's "danger" is the shell's.
// `stopped` is neutral, not red, by design: most things are stopped on purpose, only `unhealthy` and an incident turn red.

export interface StateLook {
    readonly icon: IconName;
    readonly spin: boolean;
    readonly label: string;
    readonly tone: Tone;
}

export const STATE_LOOK: Record<DeployState, StateLook> = {
    running: { icon: `check-circle`, spin: false, label: `running`, tone: `success` },
    deploying: { icon: `spinner`, spin: true, label: `deploying`, tone: `info` },
    unhealthy: { icon: `exclamation-circle`, spin: false, label: `unhealthy`, tone: `danger` },
    stopped: { icon: `stop`, spin: false, label: `stopped`, tone: `neutral` },
    unknown: { icon: `question-circle`, spin: false, label: `unknown`, tone: `neutral` },
};

export const stateInk = (state: DeployState): string => toneInk(STATE_LOOK[state].tone);

// How a managed deploy ended, in the same tones: a rollback is a failure the stack survived (warning), a refusal never
// started and waits on a person (warning), a superseded one never ran and is nobody's problem (neutral).
export const OUTCOME_LOOK: Record<DeployOutcomeWire, StateLook> = {
    queued: { icon: `clock`, spin: false, label: `queued`, tone: `info` },
    running: STATE_LOOK.deploying,
    succeeded: { icon: `check-circle`, spin: false, label: `succeeded`, tone: `success` },
    failed: { icon: `exclamation-circle`, spin: false, label: `failed`, tone: `danger` },
    "rolled-back": { icon: `undo`, spin: false, label: `rolled back`, tone: `warning` },
    refused: { icon: `ban`, spin: false, label: `refused`, tone: `warning` },
    superseded: { icon: `forward`, spin: false, label: `superseded`, tone: `neutral` },
    unknown: STATE_LOOK.unknown,
};

// A host figure's tone at thresholds an operator already thinks in: quiet under 75, worth noticing past it, acting on
// past 90. Undefined is the quiet case, which reads in the line's own ink.
export const usageTone = (percent: number): Tone | undefined => {
    if (percent >= 90) {
        return `danger`;
    }
    return percent >= 75 ? `warning` : undefined;
};

// Repository's last segment and tag only: a stack's services share a long registry prefix that would otherwise bury
// what differs. Full reference moves to the tooltip.
export const imageLabel = (image: string): string => image.split(`/`).at(-1) ?? image;
