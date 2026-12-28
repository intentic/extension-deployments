import { z } from "zod";
import type { DeployAlert, DeployResource, DeployServer, DeployService, DeployServiceState, DeployState } from "../contract.js";
import { type DeviceRowWire, type HostStatsWire, StackOwnerWireSchema } from "../deploysWire.js";
import { resolveDevice } from "./engine/devices.js";

// One connected computer's compose stacks, in the board's vocabulary: the same rows, host strip and alert log a Komodo
// board draws, so the view needs no second shape. Pure, so the mapping is tested without a daemon or a Docker.
//
// A Komodo keeps an alert log of its own; a computer doesn't. The board's incidents are edges, never a running count (a
// stopped stack must not badge for ever), so the backend keeps the last state it saw per stack and turns each move into
// or out of a broken state into an alert entry, opened and later resolved, exactly as Komodo's own log reads.

// The daemon's answer for GET /system/devices/{id}/stacks, as far as this board reads it. Parsed loosely: a field a newer
// daemon adds is no reason to drop the board.
const ServiceSchema = z.looseObject({
    service: z.string(),
    container: z.string(),
    image: z.string(),
    state: z.string(),
    status: z.string(),
    health: z.string().optional().catch(undefined),
    // Older agents omit these. A detail Docker could not supply must not cost us the whole listing.
    ports: z.array(z.string()).optional().catch(undefined),
    restart: z.string().optional().catch(undefined),
    exitCode: z.number().int().optional().catch(undefined),
    startedAt: z.string().optional().catch(undefined),
    finishedAt: z.string().optional().catch(undefined),
});
const StackSchema = z.looseObject({
    name: z.string(),
    status: z.string(),
    configFiles: z.array(z.string()).default([]),
    workingDir: z.string().optional(),
    managed: z.boolean().default(false),
    owner: StackOwnerWireSchema.partial({ sandbox: true }).optional().catch(undefined),
    sandbox: z.boolean().default(false),
    services: z.array(ServiceSchema).default([]),
});
export const DeviceStacksSchema = z.looseObject({ root: z.string(), stacks: z.array(StackSchema) });
export type DeviceStacks = z.infer<typeof DeviceStacksSchema>;
export type DeviceStack = z.infer<typeof StackSchema>;
type DeviceService = z.infer<typeof ServiceSchema>;

// A clean exit is normal for a migration. It is an outage for a service meant to stay up beside its siblings.
// Without a policy (older agents), only the code tells us which it was. Stopping a whole stack often leaves 137 or 143.
const serviceState = (service: DeviceService, running: boolean, code: number | undefined): DeployServiceState => {
    switch (service.state) {
        case "running":
            return service.health === "unhealthy" ? "failing" : service.health === "starting" ? "starting" : "up";
        case "restarting":
        case "dead":
            return "failing";
        case "created":
            return "starting";
        case "paused":
            return "down";
        case "exited":
            if (running && code !== undefined && code !== 0) {
                return "failing";
            }
            if (service.restart === "always" || service.restart === "unless-stopped") {
                return running ? "down" : "stopped";
            }
            return code === 0 ? "done" : "stopped";
        default:
            return "unknown";
    }
};

// Docker's zero date (year 1) means the container hasn't started or finished yet.
const timestamp = (iso: string | undefined): number | undefined => {
    const ms = iso === undefined ? NaN : Date.parse(iso);
    return ms >= 0 ? ms : undefined;
};

const describeStack = (stack: DeviceStack) => {
    const running = stack.services.some((service) => service.state === "running");
    let since: number | undefined;
    const services = stack.services.map((service): DeployService => {
        const { container, image, status, health, ports, restart } = service;
        const code = service.exitCode ?? Number(/^Exited \((-?\d+)\)/u.exec(status)?.[1]);
        const exitCode = Number.isFinite(code) ? code : undefined;
        const at = timestamp(service.state === "running" ? service.startedAt : service.finishedAt);
        if (service.state === "running" && at !== undefined && (since === undefined || at > since)) {
            since = at;
        }
        return {
            name: service.service,
            image,
            updateAvailable: false,
            state: serviceState(service, running, exitCode),
            status,
            container,
            ...(health === "healthy" || health === "starting" || health === "unhealthy" ? { health } : {}),
            ...(ports === undefined ? {} : { ports }),
            ...(restart === undefined ? {} : { restart }),
            ...(at === undefined ? {} : { since: at }),
            ...(exitCode === undefined ? {} : { exitCode }),
        };
    });
    const broken = services.filter((service) => service.state === "failing" || service.state === "down");
    const status = broken.length === 0 ? stack.status : broken.map((service) => `${service.name}: ${service.status}`).join(", ");
    let state: DeployState = "stopped";
    if (broken.length > 0) {
        state = "unhealthy";
    } else if (running && services.some((service) => service.state === "starting")) {
        state = "deploying";
    } else if (services.some((service) => service.state === "up")) {
        state = "running";
    }
    return { services, status, state, ...(since === undefined ? {} : { since }) };
};

export const stackState = (stack: DeviceStack): DeployState => describeStack(stack).state;

// The board's rows: stacks only, and never an Intentic sandbox's own project (the Devices view drives those).
export const deviceResources = (device: string, stacks: readonly DeviceStack[]): DeployResource[] =>
    stacks
        .filter((stack) => !stack.sandbox)
        .map((stack) => {
            const image = stack.services[0]?.image;
            return {
                kind: "stack" as const,
                id: stack.name,
                name: stack.name,
                ...describeStack(stack),
                managed: stack.managed,
                ownedElsewhere: stack.owner?.you === false,
                ...(stack.owner?.you === false && stack.owner.sandbox !== undefined ? { ownedBy: stack.owner.sandbox } : {}),
                server: device,
                ...(image === undefined ? {} : { image }),
                ...(stack.workingDir === undefined ? {} : { folder: stack.workingDir }),
                // Docker answers nothing about newer images without pulling them; `Update` (pull) is still on every row.
                updateAvailable: false,
                url: "",
            };
        });

// The sandboxes the board's computer runs, from the daemon's device list (GET /system/devices): each by the owner's name
// for it, else its slug. Undefined when the list has no row for the computer or its row could not list them (a switch
// that is off), which is not the same as a computer that runs none. Pure.
export const sandboxesOf = (device: string, rows: readonly DeviceRowWire[]): { name: string; running: boolean }[] | undefined =>
    resolveDevice(device, rows)?.row?.sandboxes?.map((box) => ({ name: box.name ?? box.slug, running: box.running }));

// The monitor checks every measured disk. Show Docker's volume when there is more than one.
export const deviceServer = (device: string, reachable: boolean, stats?: HostStatsWire): DeployServer => {
    const server: DeployServer = { id: device, name: device, state: reachable ? "ok" : "unreachable", url: "" };
    if (stats === undefined) {
        return server;
    }
    const { memory } = stats;
    if (memory.totalBytes > 0) {
        server.memTotalBytes = memory.totalBytes;
        server.memUsedBytes = memory.totalBytes - memory.availableBytes;
        server.memPercent = Math.round((server.memUsedBytes / server.memTotalBytes) * 100);
    }
    const disks = stats.disks.filter((disk) => disk.totalBytes > 0);
    const disk = disks.find((candidate) => candidate.role === "docker") ?? disks[0];
    if (disk !== undefined) {
        server.diskTotalBytes = disk.totalBytes;
        server.diskUsedBytes = disk.totalBytes - disk.freeBytes;
        server.diskPercent = Math.round((server.diskUsedBytes / server.diskTotalBytes) * 100);
    }
    return server;
};

// What the backend remembers per connection between reads: each stack's last state, and the alert log built from it.
export interface NativeMemory {
    readonly states: Readonly<Record<string, DeployState>>;
    readonly alerts: readonly DeployAlert[];
}

export const EMPTY_MEMORY: NativeMemory = { states: {}, alerts: [] };

// The log keeps the newest entries only; resolved history beyond this is nobody's business on a board.
export const ALERT_LOG_MAX = 50;

// Where a move INTO opens an alert: a breakage, from anywhere; a stop, only from up (a broken stack being stopped is the
// owner dealing with it, not news). Where a move out of resolves one: back up.
const UP: ReadonlySet<DeployState> = new Set(["running", "deploying"]);

// The alert's `to`, in the words incidents.ts reads as a breakage: a stack that went down is said as Docker says it.
const alertTarget = (state: DeployState): string | undefined => (state === "unhealthy" ? "unhealthy" : state === "stopped" ? "exited" : undefined);

// One read folded into the memory. A stack moving into a broken state, or going down from up, opens an alert; coming back
// up resolves every open alert about it; a stack that disappeared resolves its alerts too (removed is not broken). The
// first read of a connection (no states yet) opens alerts for what is broken right now, since that is news to the owner,
// but not for what is merely down. `quiet` names the stacks this board itself just stopped: their going down was asked
// for. `at` is the backend's clock.
export const foldStates = (
    memory: NativeMemory,
    device: string,
    resources: readonly DeployResource[],
    at: number,
    quiet: ReadonlySet<string> = new Set(),
): NativeMemory => {
    const states: Record<string, DeployState> = {};
    let alerts = [...memory.alerts];
    const resolveFor = (name: string): void => {
        alerts = alerts.map((alert) => (alert.resource === name && !alert.resolved ? { ...alert, resolved: true, resolvedAt: at } : alert));
    };
    for (const resource of resources) {
        states[resource.name] = resource.state;
        const before = memory.states[resource.name];
        const open = alerts.some((alert) => alert.resource === resource.name && !alert.resolved);
        const wentBroken = resource.state === "unhealthy" && (before !== "unhealthy" || !open);
        const wentDown = resource.state === "stopped" && before !== undefined && UP.has(before) && !quiet.has(resource.name);
        const to = alertTarget(resource.state);
        if ((wentBroken || wentDown) && to !== undefined) {
            alerts.unshift({
                id: `${resource.name}-${at.toString(36)}`,
                type: "StackStateChange",
                level: "critical",
                resolved: false,
                ts: at,
                resource: resource.name,
                server: device,
                ...(before === undefined ? {} : { from: before }),
                to,
            });
        } else if (UP.has(resource.state) || (resource.state === "stopped" && before === "unhealthy")) {
            resolveFor(resource.name);
        }
    }
    for (const name of Object.keys(memory.states)) {
        if (states[name] === undefined) {
            resolveFor(name);
        }
    }
    return { states, alerts: alerts.slice(0, ALERT_LOG_MAX) };
};
