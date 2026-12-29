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
import type { ViewBadge } from "@intentic/extension-api";
import { badgeOf } from "./badge";
import { type Incident, incidents, newsOf, oneEach } from "./incidents";
import { roomOf } from "./room";

// THE ESTATE, READ ONCE (2026-12-16). The board used to show one connection at a time behind a picker. It is now every
// computer at once, a list of stacks each, with an index beside it (2026-12-22: until then a map of plates, whose
// anonymous green bars were most of its ink and which said each failure four times). This module is its arithmetic,
// pure: which computers there are, which stacks each runs (a managed environment in place of the raw stack it manages),
// what is wrong with each and why, in words, what is new since the reader last looked and the badge each part of the page
// wears for it (badge.ts), what a scope shows, and which part the URL names.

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
    /** What happened to it since the reader last looked. */
    readonly news: readonly Incident[];
    /** Down with nothing wrong and nothing new: folded into its computer's "stopped" line. */
    readonly resting: boolean;
    /** Another sandbox deployed it, which alone may drive it: that one's address, where the computer said it. */
    readonly owner: { readonly url: string | undefined } | undefined;
}

/** What a computer itself needs, beside what its stacks do. */
export type MachineNeed =
    | { readonly kind: `unreachable`; readonly tone: NeedTone; readonly words: string }
    | { readonly kind: `disk`; readonly tone: NeedTone; readonly percent: number }
    | { readonly kind: `alert`; readonly tone: NeedTone; readonly words: string; readonly isNew: boolean };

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
    /** What happened to the computer itself since the reader last looked. */
    readonly news: readonly Incident[];
    /** It does not answer, and nobody has looked at it yet. */
    readonly away: boolean;
    /** Komodo's link for the server; empty on a computer. */
    readonly url: string;
    /** The OS it runs (`windows`, `linux`, `macos`), where its connection says; absent for a Komodo's server. */
    readonly platform: string | undefined;
}

export interface Estate {
    readonly machines: readonly MachinePart[];
    readonly stacks: readonly StackPart[];
    readonly manifestErrors: readonly ManifestErrorWire[];
    /** Rows the open project put out of sight. */
    readonly hidden: number;
    /** Incidents about nothing listed here (a Komodo build, a procedure), so each is still said somewhere. */
    readonly loose: readonly Incident[];
    /** The ones of those since the reader last looked. */
    readonly looseNews: readonly Incident[];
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
    readonly news: readonly Incident[];
}): StackPart => {
    const { connection, machine, resource, environment } = input;
    const name = environment?.stack ?? resource?.name ?? `?`;
    const services = resource?.services ?? [];
    const raw = resource?.state ?? `unknown`;
    // An environment's own word wins while it deploys, or where its computer did not list the stack.
    const state = environment === undefined ? raw : environment.active !== undefined || resource === undefined ? environmentState(environment) : raw;
    const problems = [...serviceProblems(services, state), ...(environment === undefined ? [] : environmentProblems(environment))];
    const incident = input.open.get(name);
    const news = input.news.filter((each) => each.alert.resource === name);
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
        news,
        resting: state === `stopped` && problems.length === 0 && news.length === 0,
        owner:
            resource?.ownedElsewhere === true || environment?.ownedElsewhere === true
                ? { url: resource?.ownedBy ?? environment?.ownedBy }
                : undefined,
    };
};

/** Whether it broke since the reader last looked; a newer image is news too, and nothing broken. */
export const brokeSince = (part: StackPart): boolean => part.news.some((incident) => incident.tone !== `info`);

// Among stacks that stand as badly, what just broke leads; a newer image only passes the ones with nothing to say.
const byWorst = (a: StackPart, b: StackPart): number =>
    STATE_RANK[a.state] - STATE_RANK[b.state] ||
    Number(brokeSince(b)) - Number(brokeSince(a)) ||
    Number(b.incident) - Number(a.incident) ||
    b.problems.length - a.problems.length ||
    Number(b.news.length > 0) - Number(a.news.length > 0) ||
    a.name.localeCompare(b.name);

// ---- the estate -----------------------------------------------------------------------------------------------------

const UNPLACED = `Not on a server`;

/** The open incidents on a board that want somebody (an update waiting is news, never a need), newest first. */
const openIncidents = (alerts: readonly DeployAlert[]): Incident[] => oneEach(incidents(alerts)).filter((incident) => incident.tone !== `info`);

/** Each incident under the name it is about; the newest, where there are several. */
const byResource = (open: readonly Incident[]): Map<string, Incident> =>
    new Map(open.toReversed().flatMap((incident) => (incident.alert.resource === undefined ? [] : [[incident.alert.resource, incident] as const])));

const needOf = (tone: Incident[`tone`]): NeedTone => (tone === `danger` ? `danger` : `warning`);

// A full disk stops every deploy and most databases on a computer, and nobody goes looking for it, so it is a need;
// memory is busy by design (a Windows computer running WSL sits at 90%), so its meter says it and nothing more.
const machineNeeds = (input: { readonly reachable: boolean; readonly reading: boolean; readonly reason: string | undefined; readonly server: DeployServer | undefined; readonly open: readonly Incident[]; readonly news: readonly Incident[] }): MachineNeed[] => {
    const needs: MachineNeed[] = [];
    if (!input.reachable && !input.reading) {
        needs.push({ kind: `unreachable`, tone: `warning`, words: input.reason ?? `Could not read its stacks` });
    }
    const disk = roomOf(input.server).find((room) => room.key === `disk`);
    if (disk?.tone === `danger`) {
        needs.push({ kind: `disk`, tone: `danger`, percent: 100 - disk.left });
    }
    for (const incident of input.open) {
        // The disk's own alert says what its meter already does, once the meter has turned.
        if (incident.alert.type !== `ServerDisk` || disk?.tone === undefined) {
            needs.push({ kind: `alert`, tone: needOf(incident.tone), words: incident.summary, isNew: input.news.some((each) => each.alert.id === incident.alert.id) });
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
    /** Open incidents about the computer itself, and which of them are new. */
    readonly open?: readonly Incident[];
    readonly news?: readonly Incident[];
    readonly seenAt: number | undefined;
    readonly platform?: string | undefined;
}): MachinePart => {
    const board = input.read.board;
    const sorted = input.parts.toSorted(byWorst);
    const live = sorted.filter((part) => !part.resting);
    const reachable = board?.reachable ?? input.read.failed === undefined;
    const reason = input.read.failed ?? board?.unreachableReason;
    const reading = board === undefined && input.read.failed === undefined;
    const news = input.news ?? [];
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
        needs: machineNeeds({ reachable, reading, reason, server: input.server, open: input.open ?? [], news }),
        news,
        away: board?.reachable === false && input.seenAt === undefined,
        url: input.server?.url ?? ``,
        platform: input.platform,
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
    /** When the reader last looked at a connection (attention.ts); its board's own mark when left out. */
    readonly seenOf?: (connection: string, board: DeployOverviewResponse) => number | undefined;
    /** The OS a computer runs, by its connection's id. */
    readonly platformOf?: (device: string) => string | undefined;
}): Estate => {
    const seenOf = input.seenOf ?? ((_connection, board) => board.seenAt);
    const machines: MachinePart[] = [];
    const shown = input.environments.filter((environment) => input.inProject(environment.repo));
    const errors = input.manifestErrors.filter((error) => input.inProject(error.repo));
    const hidden = input.environments.length - shown.length + (input.manifestErrors.length - errors.length);
    const placed = new Set<DeployEnvironmentWire>();
    const loose: Incident[] = [];
    const looseNews: Incident[] = [];
    // What no row stands for: a need is said for as long as it is open, an update waiting only while it is news.
    const unlisted = (open: readonly Incident[], news: readonly Incident[]): void => {
        loose.push(...open, ...news.filter((incident) => incident.tone === `info`));
        looseNews.push(...news);
    };
    for (const read of input.reads) {
        const { connection, board } = read;
        const alerts = openIncidents(board?.alerts ?? []);
        const open = byResource(alerts);
        const seenAt = board === undefined ? undefined : seenOf(connection, board);
        const news = newsOf(board?.alerts ?? [], seenAt);
        if (isDeviceConnection(connection)) {
            const device = deviceOf(connection);
            const here = shown.filter((environment) => environment.deviceId === device);
            const managed = new Set(input.environments.filter((environment) => environment.deviceId === device).map((environment) => environment.stack));
            const all = board?.resources ?? [];
            const parts = [
                ...here.map((environment) => {
                    placed.add(environment);
                    return partOf({ connection, machine: connection, resource: all.find((resource) => resource.name === environment.stack), environment, open, news });
                }),
                ...all
                    .filter((resource) => resource.kind !== `stack` || !managed.has(resource.name))
                    .map((resource) => partOf({ connection, machine: connection, resource, environment: undefined, open, news })),
            ];
            // A computer's board is about that computer, so an incident no listed stack answers to (one since removed) is said there.
            const known = new Set(parts.map((part) => part.name));
            const itsOwn = (incident: Incident): boolean => incident.alert.resource === undefined || !known.has(incident.alert.resource);
            unlisted([], news.filter((incident) => incident.tone === `info` && itsOwn(incident)));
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
                    open: alerts.filter(itsOwn),
                    news: news.filter((incident) => incident.tone !== `info` && itsOwn(incident)),
                    seenAt,
                    platform: input.platformOf?.(device),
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
            machines.push(frame({ key: connection, connection, name: connection, source: `komodo`, read, server: undefined, parts: [], seenAt }));
        }
        const listed = new Set((board?.resources ?? []).map((resource) => resource.name));
        const ofServer = (incident: Incident): string | undefined =>
            incident.alert.resource !== undefined && listed.has(incident.alert.resource)
                ? undefined
                : names.find((name) => name === incident.alert.resource || (incident.alert.resource === undefined && name === incident.alert.server));
        const nowhere = (incident: Incident): boolean => (incident.alert.resource === undefined || !listed.has(incident.alert.resource)) && ofServer(incident) === undefined;
        unlisted(alerts.filter(nowhere), news.filter(nowhere));
        for (const name of names) {
            const key = `${connection}#${name}`;
            const parts = (byServer.get(name) ?? []).map((resource) => partOf({ connection, machine: key, resource, environment: undefined, open, news }));
            const about = (incident: Incident): boolean => ofServer(incident) === name;
            machines.push(frame({ key, connection, name, source: `komodo`, read, server: servers.find((server) => server.name === name), parts, open: alerts.filter(about), news: news.filter(about), seenAt }));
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
                parts: environments.map((environment) => partOf({ connection, machine: connection, resource: undefined, environment, open: new Map(), news: [] })),
                seenAt: undefined,
            }),
        );
    }
    machines.sort((a, b) => placeOf(a) - placeOf(b));
    return { machines, stacks: machines.flatMap((machine) => [...machine.stacks, ...machine.resting]), manifestErrors: errors, hidden, loose, looseNews };
};

// A computer where something broke since the reader last looked leads, then one with a broken stack, so an outage is never
// below the fold. Nothing milder moves one: they otherwise keep the order they are connected in. One with no stack to list
// (nothing deployed, not answering) goes last, or a connection somebody retired would head the page above an outage.
const placeOf = (machine: MachinePart): number => {
    if (newsOn(machine).some((incident) => incident.tone === `danger`)) {
        return 0;
    }
    return machine.stacks.some((part) => part.tone === `danger`) ? 1 : carrying(machine) ? 2 : 3;
};

/** Whether a computer has any stack to list; one with none is still a place in the index. */
export const carrying = (machine: MachinePart): boolean => machine.stacks.length > 0 || machine.resting.length > 0;

/** Whether the stack a key names sits on this computer, folded or not: the row the index lights while it is open. */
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

/**
 * WHERE the page is: every computer, one of them, or one repository's stages. The index holds places and nothing else;
 * which of their stacks are listed is the Filter's, over the list (2026-12-29: until then "Needs attention" and "Stopped"
 * stood among the computers as places of their own, so "what is broken on this one" could not be asked).
 */
export type Scope = { readonly kind: `all` } | { readonly kind: `computer`; readonly key: string } | { readonly kind: `repo`; readonly repo: string };

export const ALL: Scope = { kind: `all` };

/** WHICH of a place's stacks: all, the ones that need somebody, the ones with a newer image, the ones that are down. */
export type Filter = `all` | `needs` | `updates` | `stopped`;

/** Whether a stack has a newer image to run, by the registry's word or by an alert's. */
export const updatable = (part: StackPart): boolean => part.resource?.updateAvailable === true || part.news.some((incident) => incident.tone === `info`);

/** Which filters have anything to show at a place; one that would come up empty is not offered. */
export const filtersAt = (machines: readonly MachinePart[]): { readonly updates: boolean; readonly stopped: boolean } => {
    const stacks = machines.flatMap((machine) => [...machine.stacks, ...machine.resting]);
    return { updates: stacks.some(updatable), stopped: stacks.some((part) => part.state === `stopped`) };
};

/** The computers a place is about. */
export const machinesAt = (estate: Estate, scope: Scope): readonly MachinePart[] =>
    scope.kind === `computer` ? estate.machines.filter((machine) => machine.key === scope.key) : scope.kind === `repo` ? [] : estate.machines;

// ---- the badge, part by part ----------------------------------------------------------------------------------------

/** Everything new on a computer: about itself, and about each stack it runs. */
const newsOn = (machine: MachinePart): Incident[] => [...machine.news, ...[...machine.stacks, ...machine.resting].flatMap((part) => part.news)];

/** Everything new at a place; all of them together are what the rail's tile counts. */
const newsAt = (estate: Estate, scope: Scope): Incident[] => [...(scope.kind === `all` ? estate.looseNews : []), ...machinesAt(estate, scope).flatMap(newsOn)];

/** What "Needs attention" wears: the tile's number whenever something broke, and its mark for a computer nobody could ask. */
export const needsBadge = (estate: Estate, scope: Scope = ALL): ViewBadge | undefined =>
    badgeOf({
        news: newsAt(estate, scope).filter((incident) => incident.tone !== `info`),
        away: machinesAt(estate, scope).flatMap((machine) => (machine.away ? [machine.name] : [])),
    });

/** What "Updates" wears: the tile's number when newer images are all there is to say. */
export const updatesBadge = (estate: Estate, scope: Scope = ALL): ViewBadge | undefined =>
    badgeOf({ news: newsAt(estate, scope).filter((incident) => incident.tone === `info`) });

/** What a computer wears, over the stacks of it that are listed: all of them in the index and on its own page. */
export const machineBadge = ({ machine, stacks, resting }: MachineView): ViewBadge | undefined =>
    badgeOf({
        news: [...machine.news, ...[...stacks, ...resting].flatMap((part) => part.news)],
        away: machine.away ? [machine.name] : [],
        deploying: stacks.filter((part) => part.deploying).length,
    });

/** A computer with all it runs. */
export const wholeOf = (machine: MachinePart): MachineView => ({ machine, stacks: machine.stacks, resting: machine.resting });

/** The worst thing on a computer, its own needs and its stacks' together: the mark on its glyph in the index. */
export const machineTone = (machine: MachinePart): NeedTone | undefined => {
    const tones = [...machine.needs.map((need) => need.tone), ...machine.stacks.map((part) => part.tone)];
    return tones.includes(`danger`) ? `danger` : tones.includes(`warning`) ? `warning` : undefined;
};

/** A computer that does not answer, in the index's word or two. */
export const awayWords = (machine: MachinePart): string | undefined =>
    machine.reading || machine.reachable ? undefined : /not connected|offline/iu.test(machine.reason ?? ``) ? `Offline` : `Can't be read`;

/** A computer as a scope lists it: which of its stacks, and which of those stay folded. */
export interface MachineView {
    readonly machine: MachinePart;
    readonly stacks: readonly StackPart[];
    readonly resting: readonly StackPart[];
}

const FILTERS: Record<Exclude<Filter, `all`>, (part: StackPart) => boolean> = {
    needs: (part) => part.tone !== undefined,
    updates: updatable,
    stopped: (part) => part.state === `stopped`,
};

/**
 * The computers and stacks a place shows, narrowed. What the reader typed wins over both: a search is over the whole
 * estate, stopped stacks included, or it would answer "nothing" about something one press away.
 */
export const viewOf = (estate: Estate, scope: Scope, filter: Filter, query: string): MachineView[] => {
    const all = (machine: MachinePart): readonly StackPart[] => [...machine.stacks, ...machine.resting];
    if (query.trim() !== ``) {
        return estate.machines
            .map((machine) => ({ machine, stacks: all(machine).filter((part) => matches(part, machine.name, query)), resting: [] }))
            .filter((view) => view.stacks.length > 0);
    }
    const machines = machinesAt(estate, scope);
    if (filter !== `all`) {
        return machines
            .map((machine) => ({ machine, stacks: all(machine).filter(FILTERS[filter]), resting: [] }))
            // The computer a page is about heads it whatever the filter leaves: "nothing is stopped" is said under its name.
            .filter((view) => scope.kind === `computer` || view.stacks.length > 0 || (filter === `needs` && view.machine.needs.length > 0));
    }
    // A computer with nothing on it and nothing wrong with it is in the index; among the others it would be an empty box.
    return machines.filter((machine) => scope.kind === `computer` || carrying(machine) || machine.needs.length > 0).map(wholeOf);
};

// ---- the URL --------------------------------------------------------------------------------------------------------

export type InspectorTab = `logs` | `files` | `config` | `history`;
export const INSPECTOR_TABS: readonly InspectorTab[] = [`logs`, `files`, `config`, `history`];
export const tabOf = (value: string | undefined): InspectorTab => INSPECTOR_TABS.find((tab) => tab === value) ?? `logs`;

const REPO = `repo:`;
const STATES: readonly string[] = [`needs`, `updates`, `stopped`] satisfies readonly Filter[];
const isFilter = (value: string | undefined): value is Filter => value !== undefined && STATES.includes(value);

/** `?show=`: `repo:<repository>`, else a computer's key (`device:z440`); absent is every computer. */
export const scopeOf = (value: string | undefined): Scope =>
    // Until 2026-12-29 `?show=` named a filter as well: a link that still does is about every computer.
    value === undefined || value === `` || isFilter(value)
        ? ALL
        : value.startsWith(REPO)
          ? { kind: `repo`, repo: value.slice(REPO.length) }
          : { kind: `computer`, key: value };
export const showOf = (scope: Scope): string | undefined => (scope.kind === `all` ? undefined : scope.kind === `computer` ? scope.key : `${REPO}${scope.repo}`);

/** `?state=`: `needs`, `updates`, `stopped`; absent is every stack. `?show=` answers for a link from before it. */
export const filterOf = (state: string | undefined, show?: string | undefined): Filter => (isFilter(state) ? state : isFilter(show) ? show : `all`);
