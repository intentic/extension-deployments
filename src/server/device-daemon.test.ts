import { describe, expect, test } from "vitest";
import { BOARD_LISTING_MS, daemonDevices, GLANCE_LISTING_MS } from "./device-daemon.js";
import { daemonDeploys, type DaemonRequest } from "./engine/daemon.js";

const COMPUTERS = ["rog", "z440", "omen", "marta", "jurek", "inwin", "server"];

// A daemon that lists every computer, one running sandbox each, and counts how often it was asked.
const listingDaemon = () => {
    let asked = 0;
    let refuses = false;
    const request = async (path: string): Promise<Response> => {
        expect(path).toBe("/system/devices");
        asked += 1;
        await new Promise((resolve) => setTimeout(resolve, 0));
        return refuses
            ? Response.json({ message: "not now" }, { status: 503 })
            : Response.json({
                  devices: COMPUTERS.map((id) => ({ key: id, label: id, card: id, hostId: id, online: true, sandboxes: [{ slug: `${id}-${asked}`, running: true }] })),
              });
    };
    return { api: { daemon: { request } } as unknown as Parameters<typeof daemonDevices>[0], asked: () => asked, refuse: (next: boolean) => void (refuses = next) };
};

describe("the sandboxes on each computer", () => {
    test("one look at every computer's board reads the daemon's list once", async () => {
        let clock = 1_000;
        const daemon = listingDaemon();
        const devices = daemonDevices(daemon.api, () => clock);

        const together = await Promise.all(COMPUTERS.map((id) => devices.sandboxes?.(id, BOARD_LISTING_MS)));
        expect(together).toEqual(COMPUTERS.map((id) => [{ name: `${id}-1`, running: true }]));
        expect(daemon.asked()).toBe(1);

        // One after another, as the badge reads them, a little apart.
        for (const id of COMPUTERS) {
            clock += 500;
            await devices.sandboxes?.(id, BOARD_LISTING_MS);
        }
        expect(daemon.asked()).toBe(1);

        // The open board's next poll reads it again.
        clock += BOARD_LISTING_MS;
        expect(await devices.sandboxes?.("rog", BOARD_LISTING_MS)).toEqual([{ name: "rog-2", running: true }]);
        expect(daemon.asked()).toBe(2);
    });

    test("an hour of badge polls reads the list a handful of times", async () => {
        let clock = 1_000;
        const daemon = listingDaemon();
        const devices = daemonDevices(daemon.api, () => clock);
        for (let minute = 0; minute < 60; minute += 1) {
            for (const id of COMPUTERS) {
                await devices.sandboxes?.(id, GLANCE_LISTING_MS);
            }
            clock += 60_000;
        }
        expect(daemon.asked()).toBe(6);
    });

    test("a read that failed is not kept: whoever asked hears why, and the next asker asks again", async () => {
        const daemon = listingDaemon();
        const devices = daemonDevices(daemon.api, () => 1_000);
        daemon.refuse(true);
        const refused = await Promise.allSettled([devices.sandboxes?.("rog", BOARD_LISTING_MS), devices.sandboxes?.("omen", BOARD_LISTING_MS)]);
        expect(refused.map((each) => each.status)).toEqual(["rejected", "rejected"]);
        expect(daemon.asked()).toBe(1);

        daemon.refuse(false);
        expect(await devices.sandboxes?.("rog", BOARD_LISTING_MS)).toEqual([{ name: "rog-2", running: true }]);
    });
});

// Node's fetch gives up on an answer after five minutes of its own, so a pull or a deploy that took longer was called failed
// while the computer finished it (2027-01-01).
test("what may take longer than five minutes is waited for as long as its deadline says, and a read is not", async () => {
    const asked = new Map<string, boolean | undefined>();
    const request: DaemonRequest = async (path, init) => {
        asked.set(path.split("/stacks").at(-1) ?? "", init?.patient === true && init.signal instanceof AbortSignal);
        return Response.json({ root: "/stacks", stacks: [], stack: "web", path: "/stacks/web", commit: "c", output: "" });
    };
    const devices = daemonDevices({ daemon: { request } } as unknown as Parameters<typeof daemonDevices>[0]);
    await devices.stacks("rog");
    await devices.op("rog", "web", "pull");
    await devices.deploy("rog", "web", "shop");
    expect(Object.fromEntries(asked)).toEqual({ "": false, "/web/ops/pull": true, "/web/deploy": true });
    asked.clear();
    const engine = daemonDeploys(request);
    await engine.stacks("rog");
    await engine.op("rog", "web", "pull");
    await engine.deployManaged("rog", "web", { repo: "shop", commit: "c", mode: "images" });
    expect(Object.fromEntries(asked)).toEqual({ "": false, "/web/ops/pull": true, "/web/deploy-managed": true });
});
