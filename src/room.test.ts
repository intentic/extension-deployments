import { describe, expect, test } from "vitest";
import type { DeployServer } from "./contract";
import { lasting, roomOf, tightest } from "./room";

const GB = 1024 ** 3;
const server = (over: Partial<DeployServer>): DeployServer => ({ id: `rog`, name: `rog`, state: `ok`, url: ``, ...over });
const tones = (over: Partial<DeployServer>) => Object.fromEntries(roomOf(server(over)).map((room) => [room.key, room.tone]));

describe(`roomOf`, () => {
    test(`says what is free, from bytes over the rounded percent beside them`, () => {
        const rooms = roomOf(server({ memPercent: 90, memUsedBytes: 56 * GB, memTotalBytes: 64 * GB, diskUsedBytes: 500 * GB, diskTotalBytes: 2000 * GB }));
        expect(rooms.map(({ key, left, bytes }) => [key, left, bytes?.free])).toEqual([
            [`memory`, 12.5, 8 * GB],
            [`disk`, 75, 1500 * GB],
        ]);
    });

    test(`a Komodo's shares stand alone, its CPU last`, () => {
        const rooms = roomOf(server({ cpuPercent: 23, memPercent: 61, diskPercent: 78 }));
        expect(rooms.map(({ key, left, bytes }) => [key, left, bytes])).toEqual([
            [`memory`, 39, undefined],
            [`disk`, 22, undefined],
            [`cpu`, 77, undefined],
        ]);
    });

    test(`only a full disk is a breakage`, () => {
        expect(tones({ cpuPercent: 99, memPercent: 96, diskPercent: 90 })).toEqual({ cpu: `warning`, memory: `warning`, disk: `danger` });
        expect(tones({ memPercent: 75, diskPercent: 89 })).toEqual({ memory: `warning`, disk: `warning` });
        expect(tones({ memPercent: 74, diskPercent: 10 })).toEqual({ memory: undefined, disk: undefined });
    });

    test(`a reading past its limits stays within the bar, and none is no room rather than all of it`, () => {
        expect(roomOf(server({ memUsedBytes: 70 * GB, memTotalBytes: 64 * GB, diskTotalBytes: 0, diskUsedBytes: 0 }))).toMatchObject([{ key: `memory`, left: 0, bytes: { free: 0 } }]);
        expect(roomOf(undefined)).toEqual([]);
    });
});

test(`the tightest of memory and disk stands for the computer, never a busy CPU`, () => {
    const rooms = roomOf(server({ cpuPercent: 99, memPercent: 40, diskPercent: 70 }));
    expect(tightest(lasting(rooms))).toMatchObject({ key: `disk`, left: 30 });
    expect(tightest([])).toBeUndefined();
    // rog, 2026-12-25: memory at 7.9% and disk at 8.0%, and the disk is what stops a deploy there.
    expect(tightest(roomOf(server({ memPercent: 95, diskPercent: 92 })))).toMatchObject({ key: `disk`, left: 8, tone: `danger` });
});
