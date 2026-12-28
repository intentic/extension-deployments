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
import { type DeployEnvironmentWire, type DeployOutcomeWire, isLiveOutcome, type ManifestErrorWire } from "./deploysWire";
import { environmentState, recordTime, shortCommit } from "./environments";
import { type Incident, incidents } from "./incidents";
import { roomOf } from "./room";

// THE ESTATE, READ ONCE (2026-12-16). The board used to show one connection at a time behind a picker. It is now every
// computer at once, a list of stacks each, with an index beside it (2026-12-22: until then a map of plates, whose
// anonymous green bars were most of its ink and which said each failure four times). This module is its arithmetic,
// pure: which computers there are, which stacks each runs (a managed environment in place of the raw stack it manages),
// what is wrong with each and why, in words, what the index counts, what a scope shows, and which part the URL names.

export type Source = `device` | `komodo`;

/** One thing wrong, as the list says it: what, when, and the reason it was given. */
export interface Problem {
    readonly words: string;
    /** Epoch ms it happened, where the words do not say it themselves. */
    readonly at?: number | undefined;
    /** The error's first line. */
    readonly cause?: string | undefined;
}

/** How bad: something is broken, or something waits to be seen to. */
export type NeedTone = `danger` | `warning`;

/** One stack wherever it runs: a computer's compose project, a Komodo stack or deployment, or a managed environment. */
export interface StackPart {
    /** `<connection>/<id>`: what the URL's `open` names. */
    readonly key: string;
    readonly connection: string;
    /** The computer it is listed under. */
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
    /** What is wrong, worst first; empty when nothing is. */
    readonly problems: readonly Problem[];
    /** Whether it needs somebody, and how badly; absent when it does not. */
    readonly tone: NeedTone | undefined;
    /** A deploy is queued or running. */
    readonly deploying: boolean;
    /** An open incident names it. */
    readonly incident: boolean;
    /** Down with nothing wrong: folded into its computer's "stopped" line. */
    readonly resting: boolean;
    /** Another sandbox deployed it, which alone may drive it: that one's address, where the computer said it. */
    readonly owner: { readonly url: string | undefined } | undefined;
}

/** What a computer itself needs, beside what its stacks do. */
export type MachineNeed =
    | { readonly kind: `unreachable`; readonly tone: NeedTone; readonly words: string }
    | { readonly kind: `disk`; readonly tone: NeedTone; readonly percent: number }
    | { readonly kind: `alert`; readonly tone: NeedTone; readonly words: string };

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
    readonly needs: readonly MachineNeed[];
    /** Komodo's link for the server; empty on a computer. */
    readonly url: string;
}

export interface Estate {
    readonly machines: readonly MachinePart[];
    readonly stacks: readonly StackPart[];
    readonly manifestErrors: readonly ManifestErrorWire[];
    /** Rows the open project put out of sight. */
    readonly hidden: number;
    /** Open incidents about nothing listed here (a Komodo build, a procedure), so each is still said somewhere. */
    readonly loose: readonly Incident[];
}

/** How a board read stands, per connection. */
export interface BoardRead {
    readonly connection: string;
    readonly board: DeployOverviewResponse | undefined;
    readonly failed: string | undefined;
}

const STATE_RANK: Record<DeployState, number> = { unhealthy: 0, deploying: 1, unknown: 2, running: 3, stopped: 4 };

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

/** Whether a service is one of the things wrong with its stack: broken, or down beside running siblings. */
export const inTrouble = (service: DeployService, stack: DeployState): boolean => SERVICE_TROUBLE[serviceState(service, stack)] !== undefined;

/** What is wrong with a stack's services, one phrase each: "game exited 7 days ago". */
const serviceProblems = (services: readonly DeployService[], stack: DeployState): Problem[] =>
    services.flatMap((service) => {
        const state = serviceState(service, stack);
        const trouble = SERVICE_TROUBLE[state];
        return trouble === undefined ? [] : [{ words: `${service.name} ${statusWords(service.status) ?? trouble}` }];
    });

// ---- environments ---------------------------------------------------------------------------------------------------

const LATEST_WORDS: Readonly<Partial<Record<DeployOutcomeWire, string>>> = {
    failed: `Last deploy failed`,
    "rolled-back": `Last deploy failed and was rolled back`,
    refused: `Last deploy refused`,
};

const firstLine = (text: string | undefined): string | undefined => text?.split(`\n`).find((line) => line.trim() !== ``)?.trim();

const environmentProblems = (environment: DeployEnvironmentWire): Problem[] => {
    const list: Problem[] = [];
    if (environment.ownedElsewhere) {
        list.push({ words: `Owned by another sandbox` });
    }
    const latest = environment.latest;
    if (latest !== undefined && latest.id !== environment.current?.id && latest.id !== environment.active?.id) {
        const words = LATEST_WORDS[latest.outcome];
        if (words !== undefined) {
            list.push({ words, at: recordTime(latest), cause: firstLine(latest.error) });
        }
    }
    if (environment.ungranted.length > 0) {
        list.push({ words: `${environment.ungranted.length} ${environment.ungranted.length === 1 ? `secret` : `secrets`} not granted` });
    }
    if (environment.state === `missing`) {
        list.push({ words: `Not on the computer` });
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
    readonly open: ReadonlyMap<string, Incident>;
}): StackPart => {
    const { connection, machine, resource, environment } = input;
    const name = environment?.stack ?? resource?.name ?? `?`;
    const services = resource?.services ?? [];
    const raw = resource?.state ?? `unknown`;
    // An environment's own word wins while it deploys, or where its computer did not list the stack.
    const state = environment === undefined ? raw : environment.active !== undefined || resource === undefined ? environmentState(environment) : raw;
    const problems = [...serviceProblems(services, state), ...(environment === undefined ? [] : environmentProblems(environment))];
    const incident = input.open.get(name);
    const broken = state === `unhealthy` || incident !== undefined;
    // Broken with nothing above to say how: the computer's or Komodo's own word for it, else what the incident says.
    if (problems.length === 0 && broken) {
        problems.push(
            state === `unhealthy` && resource?.status !== undefined
                ? { words: resource.status }
                : incident === undefined
                  ? { words: `Unhealthy` }
                  : { words: incident.alert.to === undefined ? incident.summary : `Went ${incident.alert.to}`, at: incident.alert.ts },
        );
    }
    const current = environment?.current;
    const deployedAt = current === undefined ? undefined : recordTime(current);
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
        tone: broken ? `danger` : problems.length > 0 ? `warning` : undefined,
        deploying: state === `deploying` || (environment?.active !== undefined && isLiveOutcome(environment.active.outcome)),
        incident: incident !== undefined,
        resting: state === `stopped` && problems.length === 0,
        owner:
            resource?.ownedElsewhere === true || environment?.ownedElsewhere === true
                ? { url: resource?.ownedBy ?? environment?.ownedBy }
                : undefined,
    };
};

const byWorst = (a: StackPart, b: StackPart): number =>
    STATE_RANK[a.state] - STATE_RANK[b.state] || Number(b.incident) - Number(a.incident) || b.problems.length - a.problems.length || a.name.localeCompare(b.name);

// ---- the estate -----------------------------------------------------------------------------------------------------

const UNPLACED = `Not on a server`;

/** The open incidents on a board that want somebody (an update waiting is news, never a need), newest first. */
const openIncidents = (alerts: readonly DeployAlert[]): Incident[] => incidents(alerts).filter((incident) => incident.tone !== `info`);

/** Each incident under the name it is about; the newest, where there are several. */
const byResource = (open: readonly Incident[]): Map<string, Incident> =>
    new Map(open.toReversed().flatMap((incident) => (incident.alert.resource === undefined ? [] : [[incident.alert.resource, incident] as const])));

const needOf = (tone: Incident[`tone`]): NeedTone => (tone === `danger` ? `danger` : `warning`);

// A full disk stops every deploy and most databases on a computer, and nobody goes looking for it, so it is a need;
// memory is busy by design (a Windows computer running WSL sits at 90%), so its meter says it and nothing more.
const machineNeeds = (input: { readonly reachable: boolean; readonly reading: boolean; readonly reason: string | undefined; readonly server: DeployServer | undefined; readonly open: readonly Incident[] }): MachineNeed[] => {
    const needs: MachineNeed[] = [];
    if (!input.reachable && !input.reading) {
        needs.push({ kind: `unreachable`, tone: `warning`, words: input.reason ?? `Could not read its stacks` });
    }
    const disk = roomOf(input.server).find((room) => room.key === `disk`);
    if (disk?.tone === `danger`) {
        needs.push({ kind: `disk`, tone: `danger`, percent: 100 - disk.left });
    }
    for (const incident of input.open) {
        // The disk's own alert says what its meter already does.
        if (incident.alert.type !== `ServerDisk` || disk === undefined) {
            needs.push({ kind: `alert`, tone: needOf(incident.tone), words: incident.summary });
        }
    }
    return needs;
};

const frame = (input: {
    readonly key: string;
    readonly connection: string;
    readonly name: string;
    readonly source: Source;
    readonly read: BoardRead;
    readonly server: DeployServer | undefined;
    readonly parts: readonly StackPart[];
    readonly sandboxes?: MachinePart[`sandboxes`];
    /** Open incidents about the computer itself. */
    readonly open?: readonly Incident[];
}): MachinePart => {
    const board = input.read.board;
    const sorted = input.parts.toSorted(byWorst);
    const live = sorted.filter((part) => !part.resting);
    const reachable = board?.reachable ?? input.read.failed === undefined;
    const reason = input.read.failed ?? board?.unreachableReason;
    const reading = board === undefined && input.read.failed === undefined;
    return {
        key: input.key,
        connection: input.connection,
        name: input.name,
        source: input.source,
        reachable,
        reason,
        reading,
        server: input.server,
        stacks: live,
        resting: sorted.filter((part) => part.resting),
        sandboxes: input.sandboxes,
        needs: machineNeeds({ reachable, reading, reason, server: input.server, open: input.open ?? [] }),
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
    const loose: Incident[] = [];
    for (const read of input.reads) {
        const { connection, board } = read;
        const alerts = openIncidents(board?.alerts ?? []);
        const open = byResource(alerts);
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
            // A computer's board is about that computer, so an incident no listed stack answers to (one since removed) is said there.
            const known = new Set(parts.map((part) => part.name));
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
                    open: alerts.filter((incident) => incident.alert.resource === undefined || !known.has(incident.alert.resource)),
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
        const listed = new Set((board?.resources ?? []).map((resource) => resource.name));
        const ofServer = (incident: Incident): string | undefined =>
            incident.alert.resource !== undefined && listed.has(incident.alert.resource)
                ? undefined
                : names.find((name) => name === incident.alert.resource || (incident.alert.resource === undefined && name === incident.alert.server));
        loose.push(...alerts.filter((incident) => (incident.alert.resource === undefined || !listed.has(incident.alert.resource)) && ofServer(incident) === undefined));
        for (const name of names) {
            const key = `${connection}#${name}`;
            const parts = (byServer.get(name) ?? []).map((resource) => partOf({ connection, machine: key, resource, environment: undefined, open }));
            machines.push(frame({ key, connection, name, source: `komodo`, read, server: servers.find((server) => server.name === name), parts, open: alerts.filter((incident) => ofServer(incident) === name) }));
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
                parts: environments.map((environment) => partOf({ connection, machine: connection, resource: undefined, environment, open: new Map() })),
            }),
        );
    }
    machines.sort((a, b) => placeOf(a) - placeOf(b));
    return { machines, stacks: machines.flatMap((machine) => [...machine.stacks, ...machine.resting]), manifestErrors: errors, hidden, loose };
};

// A computer with a broken stack leads, so an outage is never below the fold. Nothing milder moves one: they otherwise
// keep the order they are connected in. One with no stack to list (nothing deployed, not answering) goes last, or a
// connection somebody retired would head the page above an outage.
const placeOf = (machine: MachinePart): number => (machine.stacks.some((part) => part.tone === `danger`) ? 0 : carrying(machine) ? 1 : 2);

/** Whether a computer has any stack to list; one with none is still a place in the index. */
export const carrying = (machine: MachinePart): boolean => machine.stacks.length > 0 || machine.resting.length > 0;

/** Whether the stack a key names sits on this computer, folded or not: the one the index unfolds while it is open. */
export const holds = (machine: MachinePart, key: string | undefined): boolean =>
    key !== undefined && (machine.stacks.some((part) => part.key === key) || machine.resting.some((part) => part.key === key));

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

// ---- the index and what it shows ----------------------------------------------------------------------------------

/** What the page is showing: everything, what needs somebody, what is down, one computer, or one repository's stages. */
export type Scope =
    | { readonly kind: `all` | `needs` | `stopped` }
    | { readonly kind: `computer`; readonly key: string }
    | { readonly kind: `repo`; readonly repo: string };

export const ALL: Scope = { kind: `all` };

/** The index's counts, over every computer. A computer's own need (a full disk, no answer) counts beside its stacks'. */
export const tallyOf = (estate: Estate): { readonly all: number; readonly needs: number; readonly stopped: number; readonly worst: NeedTone | undefined } => {
    const tones = [...estate.stacks.flatMap((part) => (part.tone === undefined ? [] : [part.tone])), ...estate.machines.flatMap((machine) => machine.needs.map((need) => need.tone)), ...estate.loose.map((incident) => needOf(incident.tone))];
    return {
        all: estate.stacks.length,
        needs: tones.length,
        stopped: estate.stacks.filter((part) => part.state === `stopped`).length,
        worst: tones.includes(`danger`) ? `danger` : tones[0],
    };
};

/** The worst thing on a computer, its own needs and its stacks' together: the point beside its name in the index. */
export const machineTone = (machine: MachinePart): NeedTone | undefined => {
    const tones = [...machine.needs.map((need) => need.tone), ...machine.stacks.map((part) => part.tone)];
    return tones.includes(`danger`) ? `danger` : tones.includes(`warning`) ? `warning` : undefined;
};

/**
 * What the index says under a computer's name when there is no running stack to name there: why it cannot be read, that
 * everything on it is stopped, or that it runs none.
 */
export const placeWords = (machine: MachinePart): string | undefined => {
    if (machine.reading) {
        return `Reading its stacks`;
    }
    if (!machine.reachable) {
        return /not connected|offline/iu.test(machine.reason ?? ``) ? `Offline` : `Can't be read`;
    }
    if (machine.stacks.length > 0) {
        return undefined;
    }
    return machine.resting.length > 0 ? `${machine.resting.length} stopped` : `No stacks`;
};

/** A computer as a scope lists it: which of its stacks, and which of those stay folded. */
export interface MachineView {
    readonly machine: MachinePart;
    readonly stacks: readonly StackPart[];
    readonly resting: readonly StackPart[];
}

/**
 * The computers and stacks a scope shows. What the reader typed wins over the scope: a search is over the whole estate,
 * stopped stacks included, or it would answer "nothing" about something one press away.
 */
export const viewOf = (estate: Estate, scope: Scope, query: string): MachineView[] => {
    if (query.trim() !== ``) {
        return estate.machines
            .map((machine) => ({ machine, stacks: [...machine.stacks, ...machine.resting].filter((part) => matches(part, machine.name, query)), resting: [] }))
            .filter((view) => view.stacks.length > 0);
    }
    const whole = (machine: MachinePart): MachineView => ({ machine, stacks: machine.stacks, resting: machine.resting });
    switch (scope.kind) {
        case `needs`:
            return estate.machines
                .map((machine) => ({ machine, stacks: machine.stacks.filter((part) => part.tone !== undefined), resting: [] }))
                .filter((view) => view.stacks.length > 0 || view.machine.needs.length > 0);
        case `stopped`:
            return estate.machines
                .map((machine) => ({ machine, stacks: [...machine.stacks, ...machine.resting].filter((part) => part.state === `stopped`), resting: [] }))
                .filter((view) => view.stacks.length > 0);
        case `computer`:
            return estate.machines.filter((machine) => machine.key === scope.key).map(whole);
        case `repo`:
            return [];
        default:
            // A computer with nothing on it and nothing wrong with it is in the index; here it would be an empty box.
            return estate.machines.filter((machine) => carrying(machine) || machine.needs.length > 0).map(whole);
    }
};

// ---- the URL --------------------------------------------------------------------------------------------------------

export type InspectorTab = `logs` | `files` | `config` | `history`;
export const INSPECTOR_TABS: readonly InspectorTab[] = [`logs`, `files`, `config`, `history`];
export const tabOf = (value: string | undefined): InspectorTab => INSPECTOR_TABS.find((tab) => tab === value) ?? `logs`;

const REPO = `repo:`;
/** `?show=`: `needs`, `stopped`, `repo:<repository>`, else a computer's key (`device:z440`); absent is everything. */
export const scopeOf = (value: string | undefined): Scope => {
    if (value === undefined || value === ``) {
        return ALL;
    }
    if (value === `needs` || value === `stopped`) {
        return { kind: value };
    }
    return value.startsWith(REPO) ? { kind: `repo`, repo: value.slice(REPO.length) } : { kind: `computer`, key: value };
};
export const showOf = (scope: Scope): string | undefined =>
    scope.kind === `all` ? undefined : scope.kind === `computer` ? scope.key : scope.kind === `repo` ? `${REPO}${scope.repo}` : scope.kind;
