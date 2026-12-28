import { describe, expect, test } from "vitest";
import { DeployOverviewResponseSchema } from "../contract.js";
import { incidents } from "../incidents.js";
import { type DeviceStack, deviceResources, deviceServer, DeviceStacksSchema, EMPTY_MEMORY, foldStates, sandboxesOf, stackState } from "./native-overview.js";

const service = (name: string, state: string, status: string, health?: string) => ({
    service: name,
    container: `web-${name}-1`,
    image: `ghcr.io/acme/${name}:1`,
    state,
    status,
    ...(health === undefined ? {} : { health }),
});

const stack = (name: string, services: DeviceStack["services"], extra: Partial<DeviceStack> = {}): DeviceStack => ({
    name,
    status: "running(2)",
    configFiles: [`/srv/${name}/compose.yaml`],
    managed: false,
    sandbox: false,
    services,
    ...extra,
});

describe("stackState", () => {
    test("all up is running, a starting healthcheck is deploying", () => {
        expect(stackState(stack("web", [service("api", "running", "Up 2 hours")]))).toBe("running");
        expect(stackState(stack("web", [service("api", "running", "Up 3 seconds (health: starting)", "starting")]))).toBe("deploying");
    });

    test("a failing healthcheck, a crash loop or a dead container is unhealthy", () => {
        expect(stackState(stack("web", [service("api", "running", "Up 1 hour (unhealthy)", "unhealthy")]))).toBe("unhealthy");
        expect(stackState(stack("web", [service("api", "restarting", "Restarting (1) 5 seconds ago")]))).toBe("unhealthy");
        expect(stackState(stack("web", [service("api", "dead", "Dead")]))).toBe("unhealthy");
    });

    // A one-shot migration that finished is the stack working; one that failed while the rest runs is a partial outage.
    test("an exited service beside running ones counts by its exit code", () => {
        const migrated = stack("web", [service("api", "running", "Up 1 hour"), service("migrate", "exited", "Exited (0) 1 hour ago")]);
        expect(stackState(migrated)).toBe("running");
        const failed = stack("web", [service("api", "running", "Up 1 hour"), service("worker", "exited", "Exited (1) 2 minutes ago")]);
        expect(stackState(failed)).toBe("unhealthy");
    });

    // `docker stop` leaves 137 or 143 as often as 0: a whole stack down is a level, never a breakage by itself.
    test("a whole stack down is stopped whatever its exit codes", () => {
        expect(stackState(stack("web", [service("api", "exited", "Exited (137) 1 minute ago")]))).toBe("stopped");
        expect(stackState(stack("web", []))).toBe("stopped");
    });

    test.each([
        ["running", "healthy", "up", "running"],
        ["running", "starting", "starting", "deploying"],
        ["running", "unhealthy", "failing", "unhealthy"],
        ["dead", undefined, "failing", "unhealthy"],
        ["restarting", undefined, "failing", "unhealthy"],
        ["paused", undefined, "down", "unhealthy"],
        ["created", undefined, "starting", "stopped"],
        ["future", undefined, "unknown", "stopped"],
    ])("%s (%s) reads as %s on a %s stack", (state, health, expected, overall) => {
        const [row] = deviceResources("z440", [stack("web", [service("api", state, "Docker status", health)])]);
        expect(row?.services[0]?.state).toBe(expected);
        expect(row?.state).toBe(overall);
    });

    test("a created service needs a running sibling for the stack to be deploying, and a failure still wins", () => {
        const starting = [service("api", "created", "Created"), service("db", "running", "Up")];
        expect(stackState(stack("web", starting))).toBe("deploying");
        expect(stackState(stack("web", [...starting, service("worker", "dead", "Dead")]))).toBe("unhealthy");
    });

    test.each(["always", "unless-stopped", "no", "on-failure", undefined])("the staging game on z440, restart policy %s", (restart) => {
        const game = { ...service("game", "exited", "Exited (0) 7 days ago"), restart };
        const [beside, alone] = deviceResources("z440", [
            stack("staging", [game, service("web", "running", "Up 7 days"), service("db", "running", "Up 7 days")]),
            stack("stopped", [game]),
        ]);
        const longRunning = restart === "always" || restart === "unless-stopped";
        expect(beside?.services[0]).toMatchObject({ state: longRunning ? "down" : "done", exitCode: 0 });
        expect(beside?.state).toBe(longRunning ? "unhealthy" : "running");
        expect(beside?.status).toBe(longRunning ? "game: Exited (0) 7 days ago" : "running(2)");
        expect(alone?.services[0]?.state).toBe(longRunning ? "stopped" : "done");
        expect(alone?.state).toBe("stopped");
    });

    test.each(["always", "unless-stopped", "no", "on-failure", undefined])("an explicit nonzero exit beside a running service overrides %s and status prose", (restart) => {
        const game = { ...service("game", "exited", "Exited (0) 7 days ago"), restart, exitCode: 137 };
        const [beside, alone] = deviceResources("z440", [stack("staging", [game, service("web", "running", "Up")]), stack("stopped", [game])]);
        expect(beside?.services[0]).toMatchObject({ state: "failing", exitCode: 137 });
        expect(beside?.state).toBe("unhealthy");
        expect(alone?.services[0]?.state).toBe("stopped");
    });
});

describe("deviceResources", () => {
    test("maps stacks onto the board's rows and leaves sandboxes out", () => {
        const rows = deviceResources("z440", [
            stack("web", [service("api", "running", "Up 2 hours")]),
            stack("intentic-acme", [service("sandbox", "running", "Up")], { sandbox: true }),
        ]);
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ kind: "stack", id: "web", name: "web", state: "running", server: "z440", image: "ghcr.io/acme/api:1", url: "" });
        expect(rows[0]?.services).toEqual([{ name: "api", container: "web-api-1", image: "ghcr.io/acme/api:1", updateAvailable: false, state: "up", status: "Up 2 hours" }]);
        expect(rows[0]).toMatchObject({ managed: false, ownedElsewhere: false });
    });

    test("keeps Docker's details, only counting current starts toward the stack's newest one", () => {
        const startedAt = "2026-12-01T10:00:00.123456789Z";
        const finishedAt = "2026-12-02T18:00:00Z";
        const ports = ["0.0.0.0:8080->80/tcp"];
        const parsed = DeviceStacksSchema.parse({
            root: "/srv",
            stacks: [stack("web", [
                { ...service("api", "running", "Up (healthy)", "healthy"), ports, restart: "always", startedAt, finishedAt },
                { ...service("db", "running", "Up"), startedAt: "2026-11-30T12:00:00Z" },
                { ...service("init", "exited", "Exited (1)"), exitCode: 0, startedAt, finishedAt },
                { ...service("old", "exited", "Exited"), finishedAt: "0001-01-01T00:00:00Z" },
                { ...service("other", "running", "Up", "future"), startedAt: "invalid" },
            ], { managed: true, owner: { sandbox: "other", you: false } })],
        });
        const [row] = deviceResources("z440", parsed.stacks);
        expect(row).toMatchObject({ managed: true, ownedElsewhere: true, ownedBy: "other", since: Date.parse(startedAt) });
        expect(row?.services[0]).toMatchObject({ since: Date.parse(startedAt), ports, restart: "always", health: "healthy" });
        expect(row?.services[2]).toMatchObject({ since: Date.parse(finishedAt), state: "done", exitCode: 0 });
        expect(row?.services[3]).not.toHaveProperty("since");
        expect(row?.services[4]).not.toHaveProperty("health");
        expect(row?.services[4]).not.toHaveProperty("since");
    });

    test("names the sandbox a stack came from only where that is another one", () => {
        const url = "https://sandbox-a4ba63bf2aa5.sbx.intentic.dev";
        const from = (owner: DeviceStack["owner"]) => {
            const parsed = DeviceStacksSchema.parse({ root: "/srv", stacks: [stack("web", [service("api", "running", "Up")], { managed: true, owner })] });
            return deviceResources("z440", parsed.stacks)[0];
        };
        expect(from({ sandbox: url, you: false })).toMatchObject({ ownedElsewhere: true, ownedBy: url });
        expect(from({ sandbox: url, you: true })).not.toHaveProperty("ownedBy");
        // An agent that says whose it is not, without saying whose it is.
        expect(from({ you: false })).toMatchObject({ ownedElsewhere: true });
        expect(from({ you: false })).not.toHaveProperty("ownedBy");
    });

    test("says the folder a stack runs from, and nothing when compose recorded none", () => {
        const [repo, bare] = deviceResources("rog", [
            stack("mig", [service("postgres", "exited", "Exited (0) 4 weeks ago")], { workingDir: "/home/radarsu/repositories/mig" }),
            stack("web", [service("api", "running", "Up")]),
        ]);
        expect(repo?.folder).toBe("/home/radarsu/repositories/mig");
        expect(bare).not.toHaveProperty("folder");
    });

    test("names what is wrong with which service in the status line", () => {
        const [row] = deviceResources("z440", [stack("web", [
            service("api", "running", "Up 1 hour (unhealthy)", "unhealthy"), service("db", "running", "Up"), service("jobs", "paused", "Paused"),
        ])]);
        expect(row?.status).toBe("api: Up 1 hour (unhealthy), jobs: Paused");
    });

    test("the rows parse as the board's own overview", () => {
        const resources = deviceResources("z440", [stack("web", [service("api", "running", "Up")])]);
        const parsed = DeployOverviewResponseSchema.parse({ source: "device", komodoUrl: "", reachable: true, resources, servers: [], alerts: [] });
        expect(parsed.operations).toEqual([]);
        expect(parsed.agents).toEqual([]);
    });
});

describe("deviceServer", () => {
    test("uses Docker's measured volume, then the first measured volume, never a zero total", () => {
        const memory = { totalBytes: 16, availableBytes: 5 };
        const data = { path: "/srv", totalBytes: 200, freeBytes: 10 };
        const docker = { role: "docker", path: "/var/lib/docker", totalBytes: 400, freeBytes: 100 };
        expect(deviceServer("rog", true, { memory, disks: [data, docker] })).toMatchObject({
            memTotalBytes: 16, memUsedBytes: 11, memPercent: 69, diskTotalBytes: 400, diskUsedBytes: 300, diskPercent: 75,
        });
        expect(deviceServer("rog", true, { memory, disks: [data] }).diskPercent).toBe(95);
        expect(deviceServer("rog", true, { memory: { totalBytes: 0, availableBytes: 0 }, disks: [{ ...docker, totalBytes: 0 }] })).toEqual(deviceServer("rog", true));
    });
});

describe("sandboxesOf", () => {
    const row = (card: string, hostId: string, sandboxes?: { slug: string; name?: string; running: boolean }[]) => ({
        card,
        hostId,
        ...(sandboxes === undefined ? {} : { sandboxes }),
    });

    test("reads the board's own computer's row, by the owner's name for each sandbox, else its slug", () => {
        const rows = [
            row("z440", "z440", [{ slug: "sandbox-1", running: true }]),
            row("rog", "rog", [
                { slug: "sandbox-b048", name: "mig", running: false },
                { slug: "sandbox-8278", running: true },
            ]),
        ];
        expect(sandboxesOf("rog", rows)).toEqual([
            { name: "mig", running: false },
            { name: "sandbox-8278", running: true },
        ]);
    });

    test("a computer the list lacks, or one whose row could not list them, is not one that runs none", () => {
        expect(sandboxesOf("omen", [row("rog", "rog", [])])).toBeUndefined();
        expect(sandboxesOf("rog", [row("rog", "rog")])).toBeUndefined();
        expect(sandboxesOf("rog", [row("rog", "rog", [])])).toEqual([]);
    });
});

describe("foldStates", () => {
    const row = (name: string, state: "running" | "unhealthy" | "stopped" | "deploying") => ({
        kind: "stack" as const,
        id: name,
        name,
        state,
        server: "z440",
        updateAvailable: false,
        services: [],
        url: "",
    });

    test("a stack breaking opens one danger incident, and coming back resolves it", () => {
        const first = foldStates(EMPTY_MEMORY, "z440", [row("web", "running")], 1000);
        expect(first.alerts).toEqual([]);
        const broke = foldStates(first, "z440", [row("web", "unhealthy")], 2000);
        expect(incidents(broke.alerts).map((incident) => [incident.tone, incident.summary])).toEqual([["danger", "web running → unhealthy on z440"]]);
        // Still broken on the next read: no second alert.
        const still = foldStates(broke, "z440", [row("web", "unhealthy")], 3000);
        expect(still.alerts).toHaveLength(1);
        const back = foldStates(still, "z440", [row("web", "running")], 4000);
        expect(incidents(back.alerts)).toEqual([]);
        expect(back.alerts[0]).toMatchObject({ resolved: true, resolvedAt: 4000 });
        expect(foldStates(back, "z440", [row("web", "running")], 5000).alerts[0]?.resolvedAt).toBe(4000);
    });

    test("a running stack going down is news, unless this board stopped it", () => {
        const up = foldStates(EMPTY_MEMORY, "z440", [row("web", "running"), row("api", "running")], 1000);
        const down = foldStates(up, "z440", [row("web", "stopped"), row("api", "stopped")], 2000, new Set(["api"]));
        expect(incidents(down.alerts).map((incident) => incident.summary)).toEqual(["web running → exited on z440"]);
    });

    test("the first read reports what is broken now, not what is merely down", () => {
        const first = foldStates(EMPTY_MEMORY, "z440", [row("web", "unhealthy"), row("api", "stopped")], 1000);
        expect(first.alerts.map((alert) => alert.resource)).toEqual(["web"]);
        expect(first.alerts[0]?.from).toBeUndefined();
    });

    test("a stack that disappeared resolves its alerts, and a broken one stopped is dealt with", () => {
        const broke = foldStates({ states: { web: "running", api: "running" }, alerts: [] }, "z440", [row("web", "unhealthy"), row("api", "unhealthy")], 1000);
        const after = foldStates(broke, "z440", [row("api", "stopped")], 2000);
        expect(after.alerts.every((alert) => alert.resolved && alert.resolvedAt === 2000)).toBe(true);
    });
});
