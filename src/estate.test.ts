import { expect, test } from "vitest";
import { machineMark } from "./board/marks";
import { type DeployOverviewResponse, DeployOverviewResponseSchema } from "./contract";
import { DeployEnvironmentWireSchema } from "./deploysWire";
import {
    ALL,
    awayWords,
    type BoardRead,
    type Estate,
    estateOf,
    machineBadge,
    machineTone,
    matches,
    needsBadge,
    scopeOf,
    filterOf,
    filtersAt,
    machinesAt,
    serviceState,
    showOf,
    statusWords,
    tabOf,
    updatesBadge,
    viewOf,
    wholeOf,
} from "./estate";

// The estate's arithmetic: every computer at once, a managed environment in place of the raw stack it manages,
// and a stopped sibling beside running ones reading as trouble, never as "running".

const board = (over: Partial<Record<string, unknown>>): DeployOverviewResponse =>
    DeployOverviewResponseSchema.parse({ komodoUrl: ``, reachable: true, resources: [], servers: [], alerts: [], ...over });

const stack = (name: string, state: string, services: readonly Record<string, unknown>[], over: Record<string, unknown> = {}) => ({
    kind: `stack`,
    id: name,
    name,
    state,
    updateAvailable: false,
    services: services.map((service) => ({ image: `img`, updateAvailable: false, ...service })),
    url: ``,
    ...over,
});

const read = (connection: string, over: Partial<Record<string, unknown>>): BoardRead => ({ connection, board: board(over), failed: undefined });
const all = () => true;

test("a service that exited beside running siblings makes its stack unhealthy, in words", () => {
    // z440's shinobi-society-staging, 2026-12-16: `game` Exited (0) seven days ago while its siblings ran, and the old
    // board said "running". The backend now calls it failing; the row says what happened.
    const estate = estateOf({
        reads: [
            read(`device:z440`, {
                resources: [
                    stack(`shinobi-society-staging`, `unhealthy`, [
                        { name: `web`, state: `up`, status: `Up 7 days` },
                        { name: `game`, state: `down`, status: `Exited (0) 7 days ago`, restart: `unless-stopped`, exitCode: 0 },
                    ]),
                ],
            }),
        ],
        environments: [],
        manifestErrors: [],
        inProject: all,
    });
    const part = estate.stacks[0];
    expect(part?.state).toBe(`unhealthy`);
    expect(part?.problems).toEqual([{ words: `game exited 7 days ago` }]);
    expect(part?.tone).toBe(`danger`);
    expect(part?.resting).toBe(false);
});

test("a computer with a broken stack leads, one with nothing to list goes last, and a milder problem moves nothing", () => {
    const up = (name: string) => stack(name, `running`, [{ name: `a`, state: `up` }]);
    const estate = estateOf({
        reads: [
            { connection: `komodo`, board: undefined, failed: `connect ECONNREFUSED` },
            read(`device:fine`, { resources: [up(`one`)] }),
            read(`device:full`, { resources: [up(`two`)], servers: [{ id: `full`, name: `full`, state: `ok`, cpuPercent: 1, memPercent: 1, diskPercent: 96, url: `` }] }),
            read(`device:broken`, { resources: [stack(`three`, `unhealthy`, [{ name: `b`, state: `failing`, status: `Up 2 hours (unhealthy)` }])] }),
        ],
        environments: [],
        manifestErrors: [],
        inProject: all,
    });
    expect(estate.machines.map((machine) => machine.key)).toEqual([`device:broken`, `device:fine`, `device:full`, `komodo`]);
});

test("every computer is listed, worst stack first, and a stack down on purpose folds away", () => {
    const estate = estateOf({
        reads: [
            read(`device:z440`, {
                resources: [
                    stack(`alpha`, `running`, [{ name: `a`, state: `up` }]),
                    stack(`beta`, `unhealthy`, [{ name: `b`, state: `failing`, status: `Up 2 hours (unhealthy)` }]),
                    stack(`old`, `stopped`, [{ name: `o`, state: `stopped` }]),
                ],
            }),
            { connection: `device:omen`, board: undefined, failed: `omen is offline` },
        ],
        environments: [],
        manifestErrors: [],
        inProject: all,
    });
    expect(estate.machines.map((machine) => machine.name)).toEqual([`z440`, `omen`]);
    const z440 = estate.machines[0];
    expect(z440?.stacks.map((part) => part.name)).toEqual([`beta`, `alpha`]);
    expect(z440?.resting.map((part) => part.name)).toEqual([`old`]);
    expect(z440 === undefined ? undefined : machineTone(z440)).toBe(`danger`);
    expect(estate.machines[1]).toMatchObject({ reachable: false, reason: `omen is offline`, reading: false });
});

test("a managed environment takes the place of the raw stack it manages, once", () => {
    const environment = DeployEnvironmentWireSchema.parse({ repo: `shop`, stack: `shop-prod`, device: `z440`, deviceId: `z440`, state: `running` });
    const estate = estateOf({
        reads: [read(`device:z440`, { resources: [stack(`shop-prod`, `running`, [{ name: `api`, state: `up` }])] })],
        environments: [environment],
        manifestErrors: [],
        inProject: all,
    });
    expect(estate.stacks).toHaveLength(1);
    expect(estate.stacks[0]?.environment?.repo).toBe(`shop`);
    expect(estate.stacks[0]?.services.map((service) => service.name)).toEqual([`api`]);
});

test("an environment on a computer this sandbox does not read still shows, with why", () => {
    const environment = DeployEnvironmentWireSchema.parse({ repo: `shop`, stack: `shop-prod`, device: `radarsu-server`, state: `unreachable` });
    const estate = estateOf({ reads: [], environments: [environment], manifestErrors: [], inProject: all });
    expect(estate.machines).toHaveLength(1);
    expect(estate.machines[0]).toMatchObject({ name: `radarsu-server`, reachable: false });
    expect(estate.machines[0]?.reason).toMatch(/not connected/u);
});

test("the open project hides other repositories' environments and counts them once", () => {
    const shop = DeployEnvironmentWireSchema.parse({ repo: `shop`, stack: `shop-prod`, device: `z440`, deviceId: `z440`, state: `running` });
    const blog = DeployEnvironmentWireSchema.parse({ repo: `blog`, stack: `blog-prod`, device: `z440`, deviceId: `z440`, state: `running` });
    const estate = estateOf({
        reads: [read(`device:z440`, {})],
        environments: [shop, blog],
        manifestErrors: [{ repo: `blog`, error: `bad` }],
        inProject: (repo) => repo === `shop`,
    });
    expect(estate.stacks.map((part) => part.name)).toEqual([`shop-prod`]);
    expect(estate.hidden).toBe(2);
    expect(estate.manifestErrors).toEqual([]);
});

test("a Komodo is one computer per server, plus one for what it has not placed", () => {
    const estate = estateOf({
        reads: [
            read(`komodo`, {
                servers: [{ id: `s1`, name: `hetzner`, state: `ok`, url: `https://k/servers/s1` }],
                resources: [stack(`api`, `running`, [], { server: `hetzner` }), stack(`loose`, `stopped`, [])],
            }),
        ],
        environments: [],
        manifestErrors: [],
        inProject: all,
    });
    expect(estate.machines.map((machine) => [machine.name, machine.source])).toEqual([
        [`hetzner`, `komodo`],
        [`Not on a server`, `komodo`],
    ]);
    expect(estate.machines[0]?.url).toBe(`https://k/servers/s1`);
});

test("an older backend's service prose still reads as a state", () => {
    const service = { name: `x`, image: `i`, updateAvailable: false };
    expect(serviceState({ ...service, status: `Up 3 hours (unhealthy)` }, `running`)).toBe(`failing`);
    expect(serviceState({ ...service, status: `Up 3 hours (health: starting)` }, `running`)).toBe(`starting`);
    expect(serviceState({ ...service, status: `Exited (0) 2 days ago` }, `running`)).toBe(`done`);
    expect(serviceState({ ...service }, `running`)).toBe(`up`);
    expect(serviceState({ ...service, state: `down` }, `running`)).toBe(`down`);
});

test("Docker's status prose reads the way a person says it", () => {
    expect(statusWords(`Exited (0) 7 days ago`)).toBe(`exited 7 days ago`);
    expect(statusWords(`Exited (137) 2 minutes ago`)).toBe(`crashed (exit 137) 2 minutes ago`);
    expect(statusWords(`Up 2 hours (unhealthy)`)).toBe(`failing its health check`);
    expect(statusWords(`Restarting (1) 5 seconds ago`)).toBe(`restarting over and over`);
    expect(statusWords(`Up 4 hours (healthy)`)).toBe(`up 4 hours`);
    expect(statusWords(undefined)).toBeUndefined();
});

const RUNNING = [{ name: `web`, state: `up`, status: `Up 2 days` }];
const at = (iso: string): number => Date.parse(iso);

test("a failed deploy over a healthy stack is a need, with when it failed and the first line of why", () => {
    const environment = DeployEnvironmentWireSchema.parse({
        repo: `shop`,
        stack: `shop-prod`,
        device: `z440`,
        deviceId: `z440`,
        state: `running`,
        current: { id: `d1`, repo: `shop`, stack: `shop-prod`, device: `z440`, commit: `aaaaaaaa1`, trigger: { kind: `ci` }, outcome: `succeeded`, queuedAt: `2026-12-14T08:00:00.000Z`, endedAt: `2026-12-14T08:02:00.000Z` },
        latest: {
            id: `d2`,
            repo: `shop`,
            stack: `shop-prod`,
            device: `z440`,
            commit: `bbbbbbbb2`,
            trigger: { kind: `ci` },
            outcome: `failed`,
            queuedAt: `2026-12-22T07:00:00.000Z`,
            endedAt: `2026-12-22T07:50:00.000Z`,
            error: `\npull access denied for ghcr.io/shop/web\nmore of the output`,
        },
    });
    const estate = estateOf({
        reads: [read(`device:z440`, { resources: [stack(`shop-prod`, `running`, RUNNING)] })],
        environments: [environment],
        manifestErrors: [],
        inProject: all,
    });
    expect(estate.stacks[0]).toMatchObject({
        state: `running`,
        tone: `warning`,
        commit: `aaaaaaaa1`,
        problems: [{ words: `Last deploy failed`, at: at(`2026-12-22T07:50:00.000Z`), cause: `pull access denied for ghcr.io/shop/web` }],
    });
});

test("an open incident with no service to blame still says what happened", () => {
    const estate = estateOf({
        reads: [
            read(`device:z440`, {
                resources: [stack(`shop`, `running`, RUNNING)],
                alerts: [{ id: `a`, type: `StackStateChange`, level: `critical`, resolved: false, ts: 5, resource: `shop`, to: `exited` }],
            }),
        ],
        environments: [],
        manifestErrors: [],
        inProject: all,
    });
    expect(estate.stacks[0]).toMatchObject({ tone: `danger`, incident: true, problems: [{ words: `Went exited`, at: 5 }] });
});

const mixed = (): Estate =>
    estateOf({
        reads: [
            read(`device:z440`, {
                resources: [stack(`alpha`, `running`, RUNNING), stack(`beta`, `unhealthy`, [{ name: `b`, state: `failing`, status: `Up 2 hours (unhealthy)` }]), stack(`old`, `stopped`, [])],
            }),
            read(`device:omen`, {
                resources: [stack(`cache`, `running`, [{ name: `minio`, state: `up` }])],
                servers: [{ id: `omen`, name: `omen`, state: `ok`, diskUsedBytes: 911, diskTotalBytes: 953, memUsedBytes: 95, memTotalBytes: 100, url: `` }],
            }),
            read(`device:marta`, {}),
            { connection: `komodo`, board: undefined, failed: `Komodo did not answer` },
        ],
        environments: [],
        manifestErrors: [],
        inProject: all,
    });

test("a nearly full disk and a computer that cannot be read are needs of their own; busy memory is not", () => {
    const estate = mixed();
    expect(estate.machines.map((machine) => [machine.name, machine.needs.map((need) => need.kind)])).toEqual([
        [`z440`, []],
        [`omen`, [`disk`]],
        [`marta`, []],
        [`komodo`, [`unreachable`]],
    ]);
    expect(filtersAt(estate.machines)).toEqual({ updates: false, stopped: true });
});

test("what each scope lists: everything leaves out empty computers, needs keeps only what is wrong", () => {
    const estate = mixed();
    const listed = (scope: Parameters<typeof viewOf>[1], filter: Parameters<typeof viewOf>[2] = `all`) =>
        viewOf(estate, scope, filter, ``).map((view) => [view.machine.name, view.stacks.map((part) => part.name), view.resting.map((part) => part.name)]);
    expect(listed(ALL)).toEqual([
        [`z440`, [`beta`, `alpha`], [`old`]],
        [`omen`, [`cache`], []],
        [`komodo`, [], []],
    ]);
    expect(listed(ALL, `needs`)).toEqual([
        [`z440`, [`beta`], []],
        [`omen`, [], []],
        [`komodo`, [], []],
    ]);
    expect(listed(ALL, `stopped`)).toEqual([[`z440`, [`old`], []]]);
    expect(listed({ kind: `computer`, key: `device:marta` })).toEqual([[`marta`, [], []]]);
});

test("a filter narrows the place it is over, and a computer keeps its page when nothing on it answers", () => {
    const estate = mixed();
    const names = (key: string, filter: Parameters<typeof viewOf>[2]) =>
        viewOf(estate, { kind: `computer`, key }, filter, ``).map((view) => [view.machine.name, view.stacks.map((part) => part.name)]);
    expect(names(`device:z440`, `needs`)).toEqual([[`z440`, [`beta`]]]);
    expect(names(`device:z440`, `stopped`)).toEqual([[`z440`, [`old`]]]);
    expect(names(`device:marta`, `stopped`)).toEqual([[`marta`, []]]);
    expect(filtersAt(machinesAt(estate, { kind: `computer`, key: `device:marta` }))).toEqual({ updates: false, stopped: false });
});

test("a search is over every computer, whatever the page was narrowed to, and finds stopped stacks", () => {
    const names = viewOf(mixed(), { kind: `computer`, key: `device:omen` }, `needs`, `old`).flatMap((view) => view.stacks.map((part) => part.name));
    expect(names).toEqual([`old`]);
});

test("incidents about nothing listed are said by the computer whose board has them, or on their own for a Komodo", () => {
    const estate = estateOf({
        reads: [
            read(`device:z440`, { alerts: [{ id: `a`, type: `StackStateChange`, level: `critical`, resolved: false, ts: 1, resource: `removed`, to: `unhealthy` }] }),
            read(`komodo`, {
                servers: [{ id: `s1`, name: `hetzner`, state: `ok`, url: `` }],
                alerts: [
                    { id: `b`, type: `BuildFailed`, level: `critical`, resolved: false, ts: 2, resource: `site` },
                    { id: `c`, type: `ServerUnreachable`, level: `critical`, resolved: false, ts: 3, server: `hetzner` },
                ],
            }),
        ],
        environments: [],
        manifestErrors: [],
        inProject: all,
    });
    expect(estate.machines.map((machine) => [machine.name, machine.needs])).toEqual([
        [`z440`, [{ kind: `alert`, tone: `danger`, words: `removed unhealthy`, isNew: true }]],
        [`hetzner`, [{ kind: `alert`, tone: `danger`, words: `hetzner is unreachable`, isNew: true }]],
    ]);
    expect(estate.loose.map((incident) => incident.summary)).toEqual([`site failed`]);
    expect(needsBadge(estate)).toMatchObject({ count: 3, tone: `danger` });
});

test("find answers by stack, service, image, computer and repository", () => {
    const estate = estateOf({
        reads: [read(`device:z440`, { resources: [stack(`shop`, `running`, [{ name: `postgres`, image: `postgres:17`, state: `up` }])] })],
        environments: [],
        manifestErrors: [],
        inProject: all,
    });
    const part = estate.stacks[0];
    if (part === undefined) {
        throw new Error(`no part`);
    }
    expect(matches(part, `z440`, `POSTGRES:17`)).toBe(true);
    expect(matches(part, `z440`, `z44`)).toBe(true);
    expect(matches(part, `z440`, `redis`)).toBe(false);
    expect(matches(part, `z440`, ` `)).toBe(true);
});

test("the URL's words fall back to the defaults on anything else", () => {
    expect(tabOf(`files`)).toBe(`files`);
    expect(tabOf(`shell`)).toBe(`logs`);
    expect(tabOf(undefined)).toBe(`logs`);
});

test("a scope reads back from the URL as it was written", () => {
    for (const scope of [ALL, { kind: `computer`, key: `device:z440` }, { kind: `repo`, repo: `shop` }] as const) {
        expect(scopeOf(showOf(scope))).toEqual(scope);
    }
    expect(showOf(ALL)).toBeUndefined();
    expect([filterOf(undefined), filterOf(`stopped`), filterOf(`nonsense`)]).toEqual([`all`, `stopped`, `all`]);
    // A link from when `?show=` named a filter: every computer, narrowed the way it asked.
    expect([scopeOf(`needs`), filterOf(undefined, `needs`), filterOf(undefined, `device:z440`)]).toEqual([ALL, `needs`, `all`]);
});

test("only a computer that does not answer says so in words, and it is a point where one with trouble on it is a glyph", () => {
    const estate = estateOf({
        reads: [
            read(`device:up`, { resources: [stack(`one`, `running`, [{ name: `a`, state: `up` }]), stack(`old`, `stopped`, [{ name: `o`, state: `stopped` }])] }),
            read(`device:parked`, { resources: [stack(`mig`, `stopped`, [{ name: `m`, state: `stopped` }]), stack(`tools`, `stopped`, [{ name: `t`, state: `stopped` }])] }),
            read(`device:bare`, {}),
            read(`device:asleep`, { reachable: false, unreachableReason: `"asleep" is not connected right now: the device is asleep, offline, or its agent isn't running.` }),
            read(`device:shut`, { reachable: false, unreachableReason: `"Run commands" is off for shut` }),
            { connection: `device:slow`, board: undefined, failed: undefined },
        ],
        environments: [],
        manifestErrors: [],
        inProject: all,
    });
    expect(Object.fromEntries(estate.machines.map((machine) => [machine.name, awayWords(machine)]))).toEqual({
        up: undefined,
        parked: undefined,
        bare: undefined,
        asleep: `Offline`,
        shut: `Can't be read`,
        slow: undefined,
    });
    // A computer that does not answer is a point in the index; a glyph is kept for something broken on one that does.
    expect(Object.fromEntries(estate.machines.map((machine) => [machine.name, machineMark(machine).kind]))).toEqual({
        up: `up`,
        parked: `off`,
        bare: `off`,
        asleep: `away`,
        shut: `away`,
        slow: `unknown`,
    });
});

test("a stack another sandbox deployed carries that sandbox's address, a stack of this one's none", () => {
    const url = `https://sandbox-a4ba63bf2aa5.sbx.intentic.dev`;
    const up = [{ name: `web`, state: `up` }];
    const estate = estateOf({
        reads: [
            read(`device:z440`, {
                resources: [
                    stack(`mine`, `running`, up, { managed: true, ownedElsewhere: false }),
                    stack(`theirs`, `running`, up, { managed: true, ownedElsewhere: true, ownedBy: url }),
                    stack(`unnamed`, `running`, up, { managed: true, ownedElsewhere: true }),
                ],
            }),
        ],
        // Declared here and deployed from there: the environment's own word, while the computer lists nothing of it.
        environments: [DeployEnvironmentWireSchema.parse({ repo: `shop`, stack: `shop`, device: `z440`, deviceId: `z440`, state: `running`, ownedElsewhere: true, ownedBy: url })],
        manifestErrors: [],
        inProject: all,
    });
    const owners = Object.fromEntries(estate.stacks.map((part) => [part.name, part.owner]));
    expect(owners).toEqual({ mine: undefined, theirs: { url }, unnamed: { url: undefined }, shop: { url } });
});

// ---- the badge that led here ------------------------------------------------------------------------------------------

const LOOKED = 100;
const alerted = (id: string, type: string, resource: string | undefined, ts: number, over: Record<string, unknown> = {}) => ({
    id,
    type,
    level: `critical`,
    resolved: false,
    ts,
    ...(resource === undefined ? {} : { resource }),
    ...over,
});
const broke = (resource: string, ts: number) => alerted(`${resource}-${ts}`, `StackStateChange`, resource, ts, { to: `unhealthy` });
const newer = (resource: string, ts: number, id = `${resource}-image`) => alerted(id, `StackImageUpdateAvailable`, resource, ts);

const eventful = (seenOf?: () => number | undefined): Estate =>
    estateOf({
        reads: [
            read(`device:quiet`, { seenAt: LOOKED, resources: [stack(`calm`, `running`, RUNNING)] }),
            read(`device:old`, { seenAt: LOOKED, resources: [stack(`known`, `unhealthy`, RUNNING)], alerts: [broke(`known`, LOOKED - 1)] }),
            read(`device:hit`, {
                seenAt: LOOKED,
                resources: [stack(`fine`, `running`, RUNNING), stack(`known-too`, `unhealthy`, RUNNING), stack(`shop`, `unhealthy`, RUNNING)],
                alerts: [broke(`shop`, LOOKED + 1), broke(`known-too`, LOOKED - 1)],
            }),
            read(`komodo`, {
                seenAt: LOOKED,
                servers: [{ id: `s1`, name: `hetzner`, state: `ok`, url: `` }],
                resources: [
                    stack(`blog`, `running`, RUNNING, { server: `hetzner`, updateAvailable: true }),
                    stack(`parked`, `stopped`, [], { server: `hetzner` }),
                    stack(`wiki`, `running`, RUNNING, { server: `hetzner`, updateAvailable: true }),
                ],
                alerts: [
                    // One stack, three services with a newer image each: one thing to look at.
                    newer(`blog`, LOOKED + 2, `i1`),
                    newer(`blog`, LOOKED + 2, `i2`),
                    newer(`blog`, LOOKED + 2, `i3`),
                    newer(`parked`, LOOKED + 2),
                    newer(`wiki`, LOOKED - 2),
                    alerted(`b`, `BuildFailed`, `site`, LOOKED + 3),
                    alerted(`y`, `ResourceSyncPendingUpdates`, `sync`, LOOKED + 3),
                    alerted(`y0`, `ResourceSyncPendingUpdates`, `sync-seen`, LOOKED - 3),
                ],
            }),
        ],
        environments: [],
        manifestErrors: [],
        inProject: all,
        ...(seenOf === undefined ? {} : { seenOf }),
    });

test("each part of the page wears its own part of the tile's number, and a standing outage wears none", () => {
    const estate = eventful();
    // The tile says 2: the shop on `hit`, and a build no stack here stands for, which leads the page as a notice.
    expect(needsBadge(estate)).toMatchObject({ count: 2, tone: `danger` });
    expect(updatesBadge(estate)).toMatchObject({ count: 3, tone: `info` });
    expect(Object.fromEntries(estate.machines.map((machine) => [machine.name, machineBadge(wholeOf(machine))]))).toEqual({
        hit: { count: 1, tone: `danger`, tooltip: `shop unhealthy` },
        old: undefined,
        quiet: undefined,
        hetzner: { count: 2, tone: `info`, tooltip: `2 updates available` },
    });
    expect(estate.loose.map((incident) => incident.summary)).toEqual([`site failed`, `sync has a newer image`]);
});

test("what is new leads: its computer the page, its stack the ones that stand as badly", () => {
    const estate = eventful();
    expect(estate.machines.map((machine) => machine.name)).toEqual([`hit`, `old`, `quiet`, `hetzner`]);
    expect(estate.machines[0]?.stacks.map((part) => part.name)).toEqual([`shop`, `known-too`, `fine`]);
});

test("a newer image passes the stacks with nothing to say, never one with something wrong", () => {
    const estate = estateOf({
        reads: [read(`device:z440`, { resources: [stack(`api`, `running`, RUNNING), stack(`shop`, `running`, RUNNING), stack(`wiki`, `running`, RUNNING)], alerts: [newer(`wiki`, 5)] })],
        environments: [DeployEnvironmentWireSchema.parse({ repo: `shop`, stack: `shop`, device: `z440`, deviceId: `z440`, state: `running`, ownedElsewhere: false, ungranted: [`KEY`] })],
        manifestErrors: [],
        inProject: all,
    });
    expect(estate.stacks.map((part) => part.name)).toEqual([`shop`, `wiki`, `api`]);
});

test("a stopped stack with news is listed, not folded away under a number that counts it", () => {
    const hetzner = eventful().machines.find((machine) => machine.name === `hetzner`);
    expect(hetzner?.stacks.map((part) => part.name)).toEqual([`blog`, `wiki`, `parked`]);
    expect(eventful(() => LOOKED + 9).machines.find((machine) => machine.name === `hetzner`)?.resting.map((part) => part.name)).toEqual([`parked`]);
});

test("the updates list is every stack with a newer image, seen or not", () => {
    const names = (estate: Estate) => viewOf(estate, ALL, `updates`, ``).flatMap((view) => view.stacks.map((part) => part.name));
    expect(names(eventful())).toEqual([`blog`, `wiki`, `parked`]);
    expect(names(eventful(() => LOOKED + 9))).toEqual([`blog`, `wiki`]);
    expect(filtersAt(eventful().machines).updates).toBe(true);
});

test("a narrower list heads a computer with what is new among the stacks it lists", () => {
    const [stopped] = viewOf(eventful(), ALL, `stopped`, ``);
    expect(stopped === undefined ? undefined : machineBadge(stopped)).toMatchObject({ count: 1, tone: `info` });
});

test("a computer nobody could ask yet wears the tile's mark, one looked at since only its point", () => {
    const silent = (seenAt: Record<string, number>) => estateOf({ reads: [read(`device:z440`, { reachable: false, ...seenAt })], environments: [], manifestErrors: [], inProject: all });
    const mark = { mark: `exclamation-circle`, tone: `warning`, tooltip: `can't reach z440` };
    expect(needsBadge(silent({}))).toEqual(mark);
    expect(silent({}).machines.map((machine) => machineBadge(wholeOf(machine)))).toEqual([mark]);
    expect(needsBadge(silent({ seenAt: LOOKED }))).toBeUndefined();
});

test("a deploy under way turns on its computer, beside a number or alone", () => {
    const estate = estateOf({
        reads: [read(`device:z440`, { resources: [stack(`shop`, `deploying`, RUNNING)] }), read(`device:omen`, { resources: [stack(`blog`, `running`, RUNNING)] })],
        environments: [],
        manifestErrors: [],
        inProject: all,
    });
    expect(estate.machines.map((machine) => machineBadge(wholeOf(machine)))).toEqual([{ running: `1 deploying` }, undefined]);
});

test("a disk alert is said in words until the disk's own meter has turned", () => {
    const words = (diskPercent: number) =>
        estateOf({
            reads: [read(`device:z440`, { servers: [{ id: `z`, name: `z440`, state: `ok`, diskPercent, url: `` }], alerts: [alerted(`d`, `ServerDisk`, undefined, 1, { server: `z440` })] })],
            environments: [],
            manifestErrors: [],
            inProject: all,
        }).machines[0]?.needs.map((need) => need.kind);
    expect(words(60)).toEqual([`alert`]);
    expect(words(80)).toEqual([]);
});
