import { formatBytes, formatPercent } from "@intentic/extension-ui";
import { lasting, type Room, type RoomTone } from "../room";

// Room (room.ts) as it is said and coloured, the same in the index, over a list and on a computer's page.

/** The amount left, on its own: "4.9 GB", or a Komodo's "39%". */
export const freeFigure = (room: Room): string => (room.bytes === undefined ? percentLeft(room) : formatBytes(room.bytes.free));

/** Out of how much, where the computer says: "62 GB". */
export const totalFigure = (room: Room): string | undefined => (room.bytes === undefined ? undefined : formatBytes(room.bytes.total));

/** The share left, in whole percents; what is left of nearly nothing never reads as none. */
export const percentLeft = (room: Room): string => (room.left > 0 && room.left < 1 ? `<${formatPercent(1, 0)}` : formatPercent(room.left, 0));

/**
 * What a computer is running short of, in two words, for a line that has no room for figures. Its disk alone: memory runs
 * high on a computer that is simply working (one with WSL on it sits at 90%), and a word that is always there says nothing.
 */
export const shortOf = (rooms: readonly Room[]): { readonly words: string; readonly tone: RoomTone } | undefined => {
    const disk = lasting(rooms).find((room) => room.key === `disk`);
    return disk?.tone === undefined ? undefined : { words: disk.tone === `danger` ? `Disk nearly full` : `Disk low`, tone: disk.tone };
};

const FILL: Record<RoomTone, string> = { danger: `bg-danger`, warning: `bg-warning` };
export const roomFill = (room: Room): string => (room.tone === undefined ? `bg-success` : FILL[room.tone]);
/** The bar's empty part: what a spent disk's bar is nearly all of, so it wears the ink too. */
export const roomTrack = (room: Room): string => (room.tone === `danger` ? `bg-danger/25` : `bg-content/10`);

// A sliver at least, so a full computer's bar still reads as a bar with nearly nothing in it.
export const roomWidth = (room: Room): string => `${Math.max(3, room.left).toFixed(1)}%`;

/** Every figure of a computer's room on a hover card. */
export const roomTip = (name: string, rooms: readonly Room[]) =>
    rooms.length === 0
        ? undefined
        : {
              title: `Free on ${name}`,
              rows: rooms.map((room) => ({
                  label: room.label,
                  value: totalFigure(room) === undefined ? percentLeft(room) : `${freeFigure(room)} of ${totalFigure(room)}`,
                  tone: room.tone,
              })),
          };
