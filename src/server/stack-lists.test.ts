import { expect, test } from "vitest";
import { daemonDevices } from "./device-daemon.js";
import { daemonDeploys } from "./engine/daemon.js";
import { GLANCE_STACKS_MS, stackLists } from "./stack-lists.js";

// One computer's stacks behind both clients, each answer numbered by its folder, and how often it was listed.
const computer = () => {
    let clock = 1_000;
    let asked = 0;
    let refuses = false;
    const request = async (path: string): Promise<Response> => {
        if (path.includes("/ops/")) {
            return Response.json({ output: "done" });
        }
        expect(path).toBe("/system/devices/server/stacks");
        asked += 1;
        await new Promise((resolve) => setTimeout(resolve, 0));
        return refuses ? Response.json({ message: "not now" }, { status: 503 }) : Response.json({ root: `/read-${asked}`, stacks: [] });
    };
    const lists = stackLists(() => clock);
    const board = daemonDevices({ daemon: { request } } as unknown as Parameters<typeof daemonDevices>[0], () => clock, lists);
    const monitor = daemonDeploys(request, undefined, lists);
    return {
        wait: (ms: number) => void (clock += ms),
        now: () => clock,
        asked: () => asked,
        refuse: (next: boolean) => void (refuses = next),
        badge: async () => (await board.stacks("server", GLANCE_STACKS_MS)).root,
        openBoard: async () => (await board.stacks("server")).root,
        monitor: async () => (await monitor.stacks("server")).root,
        restart: () => board.op("server", "web", "restart"),
        managedRestart: () => monitor.op("server", "web", "restart"),
    };
};

test("an hour of the monitor and two windows' badges lists the computer once a minute, and no badge shows a list over two minutes old", async () => {
    const server = computer();
    let oldest = 0;
    const readAt = new Map<string, number>();
    const badge = async () => {
        const root = await server.badge();
        // Shown until the badge's next poll, a minute on.
        oldest = Math.max(oldest, server.now() + 60_000 - (readAt.get(root) ?? server.now()));
    };
    for (let minute = 0; minute < 60; minute += 1) {
        readAt.set(await server.monitor(), server.now());
        server.wait(25_000);
        await badge();
        server.wait(30_000);
        await badge();
        server.wait(5_000);
    }
    expect(server.asked()).toBe(60);
    expect(oldest).toBeLessThanOrEqual(120_000);
});

test("the monitor and an open board always read the stacks as they are now, and the badge takes what they heard", async () => {
    const server = computer();
    expect([await server.badge(), await server.monitor(), await server.badge(), await server.openBoard(), await server.badge()]).toEqual([
        "/read-1",
        "/read-2",
        "/read-2",
        "/read-3",
        "/read-3",
    ]);
});

test("a list read before an operation ended is not shown after it, whoever ran it", async () => {
    const server = computer();
    await server.monitor();
    await server.restart();
    expect(await server.badge()).toBe("/read-2");
    await server.managedRestart();
    expect(await server.badge()).toBe("/read-3");
});

test("a read that failed is not kept", async () => {
    const server = computer();
    server.refuse(true);
    await expect(server.monitor()).rejects.toThrow("not now");
    server.refuse(false);
    expect(await server.badge()).toBe("/read-2");
});
