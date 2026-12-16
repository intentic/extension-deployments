import { expect, test } from "vitest";
import { type DeployOverviewResponse, DeployOverviewResponseSchema } from "./contract";
import { DeployEnvironmentWireSchema } from "./deploysWire";
import { type BoardRead, densityFor, estateOf, lensOf, matches, serviceState, statusWords, tabOf } from "./estate";

// The estate's arithmetic: every computer drawn at once, a managed environment in place of the raw stack it manages,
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
    // board said "running". The backend now calls it failing; the plate says what happened.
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
    expect(part?.problems).toEqual([`game exited 7 days ago`]);
    expect(part?.resting).toBe(false);
});

test("every computer is a frame, worst stack first, and a stack down on purpose folds away", () => {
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
    expect(z440?.worst).toBe(`unhealthy`);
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

test("a Komodo is one frame per server, plus one for what it has not placed", () => {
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

test("the map draws less of each thing as computers grow, not everything smaller", () => {
    expect(densityFor(1)).toBe(`frames`);
    expect(densityFor(6)).toBe(`frames`);
    expect(densityFor(7)).toBe(`lines`);
    expect(densityFor(40)).toBe(`lines`);
    expect(densityFor(41)).toBe(`cells`);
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
    expect(lensOf(`pipelines`)).toBe(`pipelines`);
    expect(lensOf(`map`)).toBe(`machines`);
});
