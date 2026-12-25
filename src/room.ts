import type { DeployServer } from "./contract";

// HOW MUCH ROOM A COMPUTER HAS LEFT: its memory, its disk and, where a Komodo reports it, its CPU, each as what is free.
// The question a reader brings is "does anything else fit here", so the figure and the bar both say what is left and a
// bar drains, as an account's allowance does in the model picker. Until 2026-12-25 the bar filled with what was used
// beside a figure that said what was free, so a nearly full bar stood next to a small number and had to be worked out.
// On its own, with no kit behind it, since the estate's arithmetic reads it too.

export type RoomTone = `danger` | `warning`;

export interface Room {
    readonly key: `memory` | `disk` | `cpu`;
    readonly label: string;
    /** The share still free, 0 to 100. */
    readonly left: number;
    /** In bytes, where the computer reports them; a Komodo gives shares alone. */
    readonly bytes: { readonly free: number; readonly total: number } | undefined;
    /** Undefined while there is plenty. */
    readonly tone: RoomTone | undefined;
}

// The lines an operator already thinks in: a quarter left is worth noticing, a tenth worth acting on.
const NOTICE = 25;
const ACT = 10;

const room = (key: Room[`key`], label: string, percent: number | undefined, used?: number, total?: number): Room[] => {
    const bytes = total !== undefined && total > 0 && used !== undefined ? { free: Math.max(0, total - used), total } : undefined;
    const share = bytes === undefined ? (percent === undefined ? undefined : 100 - percent) : (bytes.free / bytes.total) * 100;
    if (share === undefined) {
        return [];
    }
    const left = Math.min(100, Math.max(0, share));
    // Only a full disk is a breakage: memory and CPU run high on a computer that is simply working.
    const tone = left <= ACT && key === `disk` ? `danger` : left <= NOTICE ? `warning` : undefined;
    return [{ key, label, left, bytes, tone }];
};

/** Memory, disk, then CPU: whichever the computer reports, none where nobody could ask it. */
export const roomOf = (server: DeployServer | undefined): readonly Room[] =>
    server === undefined
        ? []
        : [
              ...room(`memory`, `Memory`, server.memPercent, server.memUsedBytes, server.memTotalBytes),
              ...room(`disk`, `Disk`, server.diskPercent, server.diskUsedBytes, server.diskTotalBytes),
              ...room(`cpu`, `CPU`, server.cpuPercent),
          ];

/** What stays taken, which is what "does it fit" turns on: a CPU is busy one second and idle the next. */
export const lasting = (rooms: readonly Room[]): readonly Room[] => rooms.filter((each) => each.key !== `cpu`);

/**
 * The figure that stands for the computer where there is space for one: a full disk whatever the memory reads, since that
 * is the one that breaks things, else whichever has the least left.
 */
export const tightest = (rooms: readonly Room[]): Room | undefined =>
    rooms.toSorted((a, b) => Number(b.tone === `danger`) - Number(a.tone === `danger`) || a.left - b.left)[0];
