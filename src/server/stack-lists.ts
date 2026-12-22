import type { DeviceStacks } from "./native-overview.js";

// One computer's stack list, shared by whoever reads it: the monitor every minute (engine/monitor.ts), and the rail badge
// every minute from each open window (device-board.ts). A list is a docker listing on the far side of a device link, so
// the badge takes the newest one anybody asked for while it is young enough; whoever needs the stacks as they are now
// (the monitor, an open board) asks, and what it hears is the one held next.

/** How old a list the badge takes may be: as long as its own poll, so what it shows is two minutes old at most. */
export const GLANCE_STACKS_MS = 60_000;

export interface StackLists {
    /** The list held for `device` where it was asked for less than `maxAgeMs` ago (one still on its way included), else what `ask` answers. */
    readonly read: (device: string, maxAgeMs: number, ask: () => Promise<DeviceStacks>) => Promise<DeviceStacks>;
    /** Runs what changes the computer's stacks, then lets its list go: one read midway shows a stack that is only restarting as down. */
    readonly changing: <T>(device: string, change: Promise<T>) => Promise<T>;
}

export const stackLists = (now: () => number = Date.now): StackLists => {
    const held = new Map<string, { readonly askedAt: number; readonly list: Promise<DeviceStacks> }>();
    return {
        read: (device, maxAgeMs, ask) => {
            const have = held.get(device);
            if (have !== undefined && now() - have.askedAt < maxAgeMs) {
                return have.list;
            }
            const asked = { askedAt: now(), list: ask() };
            held.set(device, asked);
            asked.list.catch(() => {
                // Its askers hear why; the next one asks again.
                if (held.get(device) === asked) {
                    held.delete(device);
                }
            });
            return asked.list;
        },
        changing: (device, change) => change.finally(() => held.delete(device)),
    };
};
