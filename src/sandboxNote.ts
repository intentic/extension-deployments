// What a computer's board says of the Intentic sandboxes it runs. They are never rows on it: a sandbox is not a compose
// stack, and Devices starts, stops and moves it. Said all the same, since a board that lists five stacks on a computer
// running eight sandboxes reads as missing them, and a stack named like a sandbox (`mig`, a repository's dev database)
// reads as that sandbox stopped. Pure.

export interface SandboxNote {
    readonly title: string;
    readonly description: string;
}

const listed = (names: readonly string[]): string => names.join(`, `);

export const sandboxNote = (device: string, sandboxes: readonly { name: string; running: boolean }[] | undefined): SandboxNote | undefined => {
    if (sandboxes === undefined || sandboxes.length === 0) {
        return undefined;
    }
    const running = sandboxes.filter((box) => box.running).map((box) => box.name);
    const stopped = sandboxes.filter((box) => !box.running).map((box) => box.name);
    const parts = [running.length > 0 ? `Running: ${listed(running)}.` : ``, stopped.length > 0 ? `Stopped or asleep: ${listed(stopped)}.` : ``];
    return {
        title: `${sandboxes.length} ${sandboxes.length === 1 ? `sandbox` : `sandboxes`} also on ${device}`,
        description: `${parts.filter((part) => part !== ``).join(` `)} Sandboxes aren't compose stacks, so they're managed on Devices, not here.`,
    };
};
