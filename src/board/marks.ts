import { type MachinePart, machineTone, type StackPart } from "../estate";

// Which mark a stack or a computer wears (StateMark.vue draws them), and the word a screen reader hears for it. Pure.

export interface MarkLook {
    readonly kind: `up` | `off` | `busy` | `danger` | `warning` | `away` | `unknown`;
    readonly word: string;
}

export const stackMark = (part: StackPart): MarkLook => {
    if (part.deploying) {
        return { kind: `busy`, word: `deploying` };
    }
    if (part.tone !== undefined) {
        return { kind: part.tone, word: part.tone === `warning` ? `${part.state}, needs attention` : part.state };
    }
    return { kind: part.state === `running` ? `up` : part.state === `stopped` ? `off` : `unknown`, word: part.state };
};

/**
 * A computer's: the worst thing on it, else whether anything runs there. One nobody can ask is a point rather than a
 * glyph: a computer that is switched off is not as loud as one with something broken on it.
 */
export const machineMark = (machine: MachinePart): MarkLook => {
    if (machine.reading) {
        return { kind: `unknown`, word: `being read` };
    }
    if (!machine.reachable) {
        return { kind: `away`, word: `not answering` };
    }
    const tone = machineTone(machine);
    if (tone !== undefined) {
        return { kind: tone, word: `needs attention` };
    }
    return machine.stacks.length > 0 ? { kind: `up`, word: `running` } : { kind: `off`, word: `nothing running` };
};
