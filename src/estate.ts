import {
    type DeployAlert,
    type DeployOverviewResponse,
    type DeployResource,
    type DeployServer,
    type DeployService,
    type DeployServiceState,
    type DeployState,
    deviceOf,
    isDeviceConnection,
} from "./contract";
import { type DeployEnvironmentWire, isLiveOutcome, type ManifestErrorWire } from "./deploysWire";
import { environmentState, recordTime, shortCommit } from "./environments";
import { incidents } from "./incidents";

// THE ESTATE, DRAWN ONCE (2026-12-16). The board used to show one connection at a time behind a picker, a stack as a row
// whose services were a drawer away. It is now every computer at once, each a frame holding its stacks as plates, a
// plate's edge cut into one segment per service. This module is that picture's arithmetic, pure: which computers there
// are, which stacks each runs (a managed environment in place of the raw stack it manages), what is wrong with each in
// words, which state wins, how dense the map can afford to be, and which part the URL names.

export type Source = `device` | `komodo`;

/** One stack wherever it runs: a computer's compose project, a Komodo stack or deployment, or a managed environment. */
export interface StackPart {
    /** `<connection>/<id>`: what the URL's `open` names. */
    readonly key: string;
    readonly connection: string;
    /** The machine frame it sits in. */
    readonly machine: string;
    readonly name: string;
    readonly state: DeployState;
    readonly services: readonly DeployService[];
    /** The raw stack as the computer or Komodo lists it; absent for an environment its computer did not list. */
    readonly resource: DeployResource | undefined;
    /** The managed environment, when a repository declares this stack. */
    readonly environment: DeployEnvironmentWire | undefined;
    /** Epoch ms: deployed at (an environment's current deploy), else up since. */
    readonly since: number | undefined;
    /** The commit it runs, when Intentic deployed it. */
    readonly commit: string | undefined;
    /** What is wrong, in a few words, worst first; empty when nothing is. */
    readonly problems: readonly string[];
    /** A deploy is queued or running. */
    readonly deploying: boolean;
    /** An open incident names it. */
    readonly incident: boolean;
    /** Down with nothing wrong: folded into its frame's "stopped" plate. */
    readonly resting: boolean;
}

/** One computer, or one of a Komodo's servers. */
export interface MachinePart {
    readonly key: string;
    readonly connection: string;
    readonly name: string;
    readonly source: Source;
    /** The board answered; false is "could not ask", never "down". */
    readonly reachable: boolean;
    readonly reason: string | undefined;
    /** Still reading its first board. */
    readonly reading: boolean;
    readonly server: DeployServer | undefined;
    /** Stacks with something to show, worst first. */
    readonly stacks: readonly StackPart[];
    /** Stacks down on purpose (nothing wrong), folded. */
    readonly resting: readonly StackPart[];
    readonly sandboxes: readonly { readonly name: string; readonly running: boolean }[] | undefined;
    readonly worst: DeployState;
    /** Komodo's link for the server; empty on a computer. */
    readonly url: string;
}

export interface Estate {
    readonly machines: readonly MachinePart[];
    readonly stacks: readonly StackPart[];
    readonly manifestErrors: readonly ManifestErrorWire[];
    /** Rows the open project put out of sight. */
    readonly hidden: number;
}

/** How a board read stands, per connection. */
export interface BoardRead {
    readonly connection: string;
    readonly board: DeployOverviewResponse | undefined;
    readonly failed: string | undefined;
}

const STATE_RANK: Record<DeployState, number> = { unhealthy: 0, deploying: 1, unknown: 2, running: 3, stopped: 4 };

/** The worse of two states, for a frame's mark and the order plates sit in. */
export const worseState = (a: DeployState, b: DeployState): DeployState => (STATE_RANK[a] <= STATE_RANK[b] ? a : b);

export const stackKey = (connection: string, id: string): string => `${connection}/${id}`;

// ---- services -------------------------------------------------------------------------------------------------------

/** A service's state when the backend predates per-service states: Docker's prose read the old way. */
const legacyState = (service: DeployService, stack: DeployState): DeployServiceState => {
    const status = service.status ?? ``;
    if (/\(unhealthy\)|Restarting|Dead/u.test(status)) {
        return `failing`;
    }
    if (/^Up\b/u.test(status)) {
        return /health: starting/u.test(status) ? `starting` : `up`;
    }
    if (/^Exited \(0\)/u.test(status)) {
        return `done`;
    }
    if (status === ``) {
        return stack === `running` || stack === `deploying` ? `up` : stack === `stopped` ? `stopped` : `unknown`;
    }
    return stack === `stopped` ? `stopped` : `unknown`;
};

export const serviceState = (service: DeployService, stack: DeployState): DeployServiceState => service.state ?? legacyState(service, stack);

/** Docker's status prose as a reader says it: "Exited (0) 7 days ago" → "exited 7 days ago". */
export const statusWords = (status: string | undefined): string | undefined => {
    if (status === undefined || status === ``) {
        return undefined;
    }
    const exited = /^Exited \((-?\d+)\) (.+)$/u.exec(status);
    if (exited !== null) {
        return exited[1] === `0` ? `exited ${exited[2]}` : `crashed (exit ${exited[1]}) ${exited[2]}`;
    }
    if (/\(unhealthy\)/u.test(status)) {
        return `failing its health check`;
    }
    if (/^Restarting/u.test(status)) {
        return `restarting over and over`;
    }
    const up = /^Up (.+?)(?: \((?:healthy|health: starting)\))?$/u.exec(status);
    if (up !== null) {
        return `up ${up[1]}`;
    }
    return status.charAt(0).toLowerCase() + status.slice(1);
};

const SERVICE_TROUBLE: Readonly<Partial<Record<DeployServiceState, string>>> = { failing: `failing`, down: `down` };

/** What is wrong with a stack's services, one phrase each: "game exited 7 days ago". */
const serviceProblems = (services: readonly DeployService[], stack: DeployState): string[] =>
    services.flatMap((service) => {
        const state = serviceState(service, stack);
        const trouble = SERVICE_TROUBLE[state];
        return trouble === undefined ? [] : [`${service.name} ${statusWords(service.status) ?? trouble}`];
    });

// ---- environments ---------------------------------------------------------------------------------------------------

const environmentProblems = (environment: DeployEnvironmentWire): string[] => {
    const list: string[] = [];
    if (environment.ownedElsewhere) {
        list.push(`owned by another sandbox`);
    }
    const latest = environment.latest;
    if (latest !== undefined && latest.id !== environment.current?.id && latest.id !== environment.active?.id) {
        if (latest.outcome === `failed`) {
            list.push(`last deploy failed`);
        } else if (latest.outcome === `rolled-back`) {
            list.push(`last deploy rolled back`);
        } else if (latest.outcome === `refused`) {
            list.push(`last deploy refused`);
        }
    }
    if (environment.ungranted.length > 0) {
        list.push(`${environment.ungranted.length} ${environment.ungranted.length === 1 ? `secret` : `secrets`} not granted`);
    }
    if (environment.state === `missing`) {
        list.push(`not on the computer`);
    }
    return list;
};

const newestStart = (services: readonly DeployService[]): number | undefined =>
    services.reduce<number | undefined>((best, service) => {
        if (service.since === undefined || (service.state !== undefined && service.state !== `up` && service.state !== `starting`)) {
            return best;
        }
        return best === undefined || service.since > best ? service.since : best;
    }, undefined);

const partOf = (input: {
    readonly connection: string;
    readonly machine: string;
    readonly resource: DeployResource | undefined;
    readonly environment: DeployEnvironmentWire | undefined;
    readonly open: ReadonlySet<string>;
}): StackPart => {
    const { connection, machine, resource, environment } = input;
    const name = environment?.stack ?? resource?.name ?? `?`;
    const services = resource?.services ?? [];
    const raw = resource?.state ?? `unknown`;
    // An environment's own word wins while it deploys, or where its computer did not list the stack.
    const state = environment === undefined ? raw : environment.active !== undefined || resource === undefined ? environmentState(environment) : raw;
    const problems = [...serviceProblems(services, state), ...(environment === undefined ? [] : environmentProblems(environment))];
    if (problems.length === 0 && state === `unhealthy` && resource?.status !== undefined) {
        problems.push(resource.status);
    }
    const current = environment?.current;
    const deployedAt = current === undefined ? undefined : recordTime(current);
    const incident = input.open.has(name);
    return {
        key: stackKey(connection, resource?.id ?? name),
        connection,
        machine,
        name,
        state,
        services,
        resource,
        environment,
        since: deployedAt ?? resource?.since ?? newestStart(services),
        commit: current?.commit,
        problems,
        deploying: state === `deploying` || (environment?.active !== undefined && isLiveOutcome(environment.active.outcome)),
        incident,
        resting: state === `stopped` && problems.length === 0 && !incident,
    };
};

const byWorst = (a: StackPart, b: StackPart): number =>
    STATE_RANK[a.state] - STATE_RANK[b.state] || Number(b.incident) - Number(a.incident) || b.problems.length - a.problems.length || a.name.localeCompare(b.name);

// ---- the estate -----------------------------------------------------------------------------------------------------

const UNPLACED = `Not on a server`;

/** Names of the stacks an open incident on this board is about. */
const openNames = (alerts: readonly DeployAlert[]): Set<string> =>
    new Set(incidents(alerts).flatMap((incident) => (incident.alert.resource === undefined || incident.tone === `info` ? [] : [incident.alert.resource])));

const frame = (input: {
    readonly key: string;
    readonly connection: string;
    readonly name: string;
    readonly source: Source;
    readonly read: BoardRead;
    readonly server: DeployServer | undefined;
    readonly parts: readonly StackPart[];
    readonly sandboxes?: MachinePart[`sandboxes`];
}): MachinePart => {
    const board = input.read.board;
    const sorted = input.parts.toSorted(byWorst);
    const live = sorted.filter((part) => !part.resting);
    return {
        key: input.key,
        connection: input.connection,
        name: input.name,
        source: input.source,
        reachable: board?.reachable ?? input.read.failed === undefined,
        reason: input.read.failed ?? board?.unreachableReason,
        reading: board === undefined && input.read.failed === undefined,
        server: input.server,
        stacks: live,
        resting: sorted.filter((part) => part.resting),
        sandboxes: input.sandboxes,
        worst: input.parts.reduce<DeployState>((worst, part) => worseState(worst, part.state), `stopped`),
        url: input.server?.url ?? ``,
    };
};

/**
 * Every computer and every stack, from each connection's board and the workspace's environments. A device board's
 * environments take the place of the raw stacks they manage (environmentsOnBoard); a Komodo board is one frame per server.
 */
export const estateOf = (input: {
    readonly reads: readonly BoardRead[];
    readonly environments: readonly DeployEnvironmentWire[];
    readonly manifestErrors: readonly ManifestErrorWire[];
    readonly inProject: (repo: string) => boolean;
}): Estate => {
    const machines: MachinePart[] = [];
    const shown = input.environments.filter((environment) => input.inProject(environment.repo));
    const errors = input.manifestErrors.filter((error) => input.inProject(error.repo));
    const hidden = input.environments.length - shown.length + (input.manifestErrors.length - errors.length);
    const placed = new Set<DeployEnvironmentWire>();
    for (const read of input.reads) {
        const { connection, board } = read;
        const open = openNames(board?.alerts ?? []);
        if (isDeviceConnection(connection)) {
            const device = deviceOf(connection);
            const here = shown.filter((environment) => environment.deviceId === device);
            const managed = new Set(input.environments.filter((environment) => environment.deviceId === device).map((environment) => environment.stack));
            const all = board?.resources ?? [];
            const parts = [
                ...here.map((environment) => {
                    placed.add(environment);
                    return partOf({ connection, machine: connection, resource: all.find((resource) => resource.name === environment.stack), environment, open });
                }),
                ...all
                    .filter((resource) => resource.kind !== `stack` || !managed.has(resource.name))
                    .map((resource) => partOf({ connection, machine: connection, resource, environment: undefined, open })),
            ];
            machines.push(
                frame({
                    key: connection,
                    connection,
                    name: device,
                    source: `device`,
                    read,
                    server: board?.servers[0],
                    parts,
                    sandboxes: board?.sandboxes,
                }),
            );
            continue;
        }
        // A Komodo: one frame per server, and one for what it has not placed.
        const servers = board?.servers ?? [];
        const byServer = new Map<string, DeployResource[]>();
        for (const resource of board?.resources ?? []) {
            const server = resource.server ?? UNPLACED;
            byServer.set(server, [...(byServer.get(server) ?? []), resource]);
        }
        const names = [...servers.map((server) => server.name), ...[...byServer.keys()].filter((name) => !servers.some((server) => server.name === name))];
        if (names.length === 0) {
            machines.push(frame({ key: connection, connection, name: connection, source: `komodo`, read, server: undefined, parts: [] }));
        }
        for (const name of names) {
            const key = `${connection}#${name}`;
            const parts = (byServer.get(name) ?? []).map((resource) => partOf({ connection, machine: key, resource, environment: undefined, open }));
            machines.push(frame({ key, connection, name, source: `komodo`, read, server: servers.find((server) => server.name === name), parts }));
        }
    }
    // Environments whose computer is not one of the board's connections (not paired here, or named wrong in the manifest):
    // a frame per computer the manifest names, so each still shows once, with why it cannot be read.
    const unplaced = new Map<string, DeployEnvironmentWire[]>();
    for (const environment of shown.filter((candidate) => !placed.has(candidate))) {
        unplaced.set(environment.device, [...(unplaced.get(environment.device) ?? []), environment]);
    }
    for (const [device, environments] of unplaced) {
        const connection = `unplaced:${device}`;
        const reason = environments.flatMap((environment) => environment.problems)[0] ?? `${device} is not connected to this sandbox`;
        machines.push(
            frame({
                key: connection,
                connection,
                name: device,
                source: `device`,
                read: { connection, board: undefined, failed: reason },
                server: undefined,
                parts: environments.map((environment) => partOf({ connection, machine: connection, resource: undefined, environment, open: new Set() })),
            }),
        );
    }
    return { machines, stacks: machines.flatMap((machine) => [...machine.stacks, ...machine.resting]), manifestErrors: errors, hidden };
};

/** Frames with stacks to draw, and the rest (nothing deployed, unreachable, reading) as a line of chips. */
export const carrying = (machine: MachinePart): boolean => machine.stacks.length > 0 || machine.resting.length > 0;

/** Whether the stack a key names sits on this computer, folded or not: where the open stack is, beside the inspector. */
export const holds = (machine: MachinePart, key: string | undefined): boolean =>
    key !== undefined && (machine.stacks.some((part) => part.key === key) || machine.resting.some((part) => part.key === key));

// ---- density --------------------------------------------------------------------------------------------------------

/**
 * How much of each thing the map can afford to draw: every frame whole up to six computers with stacks, one line per
 * computer up to forty, then a cell per stack. Less of each thing rather than everything smaller.
 */
export type Density = `frames` | `lines` | `cells`;
export const densityFor = (carryingCount: number): Density => (carryingCount <= 6 ? `frames` : carryingCount <= 40 ? `lines` : `cells`);

// ---- find -----------------------------------------------------------------------------------------------------------

/** Whether a stack answers what the reader typed: its name, a service, an image, its commit, its repository, its computer. */
export const matches = (part: StackPart, machine: string, query: string): boolean => {
    const needle = query.trim().toLowerCase();
    if (needle === ``) {
        return true;
    }
    const hay = [
        part.name,
        machine,
        part.commit ?? ``,
        part.environment?.repo ?? ``,
        part.resource?.image ?? ``,
        ...part.services.flatMap((service) => [service.name, service.image]),
    ];
    return hay.some((value) => value.toLowerCase().includes(needle));
};

// ---- the plate's facts ----------------------------------------------------------------------------------------------

/** The plate's right-hand line: the commit it runs and when it went out, else how long it has been up. */
export const plateMeta = (part: StackPart, ago: (at: number) => string, lasted: (at: number) => string): string | undefined => {
    if (part.environment?.active !== undefined) {
        return `deploying ${shortCommit(part.environment.active.commit)}`;
    }
    if (part.commit !== undefined) {
        return part.since === undefined ? shortCommit(part.commit) : `${shortCommit(part.commit)} · ${ago(part.since)}`;
    }
    if (part.state === `running` && part.since !== undefined) {
        return `up ${lasted(part.since)}`;
    }
    return undefined;
};

// ---- the URL --------------------------------------------------------------------------------------------------------

export type InspectorTab = `logs` | `files` | `config` | `history`;
export const INSPECTOR_TABS: readonly InspectorTab[] = [`logs`, `files`, `config`, `history`];
export const tabOf = (value: string | undefined): InspectorTab => INSPECTOR_TABS.find((tab) => tab === value) ?? `logs`;

export type Lens = `machines` | `pipelines`;
export const lensOf = (value: string | undefined): Lens => (value === `pipelines` ? `pipelines` : `machines`);
