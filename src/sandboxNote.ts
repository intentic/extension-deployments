// What a computer's board says of the Intentic sandboxes it runs, on a hover card. They are never rows on it: a sandbox
// is not a compose stack, and Devices starts, stops and moves it. Named all the same, since a board that lists five
// stacks on a computer running eight sandboxes reads as missing them, and a stack named like a sandbox (`mig`, a
// repository's dev database) reads as that sandbox stopped. Pure.

export interface SandboxNote {
    readonly title: string;
    readonly rows: readonly { readonly label: string; readonly value: string }[];
    readonly note: string;
}

export const sandboxNote = (device: string, sandboxes: readonly { name: string; running: boolean }[] | undefined): SandboxNote | undefined => {
    if (sandboxes === undefined || sandboxes.length === 0) {
        return undefined;
    }
    const named = (running: boolean): string =>
        sandboxes
            .filter((box) => box.running === running)
            .map((box) => box.name)
            .join(`, `);
    return {
        title: `Sandboxes on ${device}`,
        rows: [
            { label: `Running`, value: named(true) },
            { label: `Stopped`, value: named(false) },
        ].filter((row) => row.value !== ``),
        note: `Managed on Devices`,
    };
};
