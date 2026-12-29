import type { IconName } from "@intentic/extension-ui";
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

/** What stands wrong on a computer, as the mark on its glyph in the index; nothing where all is well or nobody can ask it. */
export const machineTrouble = (machine: MachinePart): MarkLook | undefined => {
    const tone = machine.reading || !machine.reachable ? undefined : machineTone(machine);
    return tone === undefined ? undefined : { kind: tone, word: `needs attention` };
};

/** A computer's own, on its page: the worst thing on it, else whether anything runs there. */
export const machineMark = (machine: MachinePart): MarkLook => {
    if (machine.reading) {
        return { kind: `unknown`, word: `being read` };
    }
    if (!machine.reachable) {
        return { kind: `away`, word: `not answering` };
    }
    return machineTrouble(machine) ?? (machine.stacks.length > 0 ? { kind: `up`, word: `running` } : { kind: `off`, word: `nothing running` });
};

const OS_GLYPHS: Readonly<Record<string, IconName>> = { windows: `windows`, win32: `windows`, linux: `linux`, macos: `apple`, darwin: `apple` };
/** A computer by the OS it runs, as the Devices page draws it; one nobody has said is a plain server. */
export const machineGlyph = (machine: MachinePart): IconName => OS_GLYPHS[machine.platform ?? ``] ?? `server`;
