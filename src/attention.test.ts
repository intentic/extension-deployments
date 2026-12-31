import type { HostQuery, IntenticApi } from "@intentic/extension-api";
import { computed, nextTick, ref, watchEffect } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetSandboxScope } from "@intentic/extension-api";
import { deployBoards, deploymentsBadge, rereadBoard, seenOf, startVisit, tellBoards, watchConnections } from "./attention";
import { estateOf, machineBadge, needsBadge, updatesBadge, wholeOf } from "./estate";
import { bindHost } from "./host";
import { OVERVIEW_POLL_MS, overviewQuery } from "./overviewQuery";

// The host's cache as the badge meets it through `api.sandbox.fetch`: an entry younger than the read's `staleTime` is
// answered as it stands, anything else is asked for and stored. `key` scopes as the host's does, by a fixed sandbox.
const cachingSandbox = (cache = new Map<string, { readonly data: unknown; readonly at: number }>()) => ({
    reachable: () => true,
    key: (...parts: readonly string[]) => [`sandbox`, ...parts],
    fetch: async (query: HostQuery) => {
        const key = JSON.stringify(query.queryKey);
        const held = cache.get(key);
        if (held !== undefined && Date.now() - held.at < (query.staleTime ?? 0)) {
            return held.data;
        }
        const data = await query.queryFn();
        cache.set(key, { data, at: Date.now() });
        return data;
    },
});

// Pins that watchConnections (called from detect(), inside the host's render computed) must not leave that computed
// depending on its own writes, or a self-dirtying reactive list loops until Vue gives up and hangs the shell.
describe(`watchConnections`, () => {
    // watched/boards are module state; reset before each test so one test's connections don't leak into the next.
    beforeEach(resetSandboxScope);

    it(`leaves the computed that called it with no dependency on its own bookkeeping`, async () => {
        let passes = 0;
        // Stand-in for whatever else the real computed reads; nudging it is what starts and re-triggers the loop.
        const elsewhere = ref(0);
        // Stands in for the rail's `tiles`; detect() returns a fresh array each pass, same as the real one.
        const activations = computed(() => {
            passes += 1;
            void elsewhere.value;
            const connections = [`production`, `staging`];
            watchConnections(connections);
            return [...connections];
        });
        const stop = watchEffect(() => void activations.value);
        await nextTick();

        elsewhere.value += 1;
        // Vue throws in dev when it aborts the flush for the loop; caught so the assertion is on the pass count.
        await nextTick().catch(() => undefined);
        stop();

        expect(passes).toBe(2);
    });

    it(`polls a newly seen connection at once, so its tile badges on first render`, async () => {
        const asked: string[] = [];
        bindHost({
            sandbox: cachingSandbox(),
            backend: {
                json: (path: string) => {
                    asked.push(path);
                    return Promise.resolve({ komodoUrl: `https://komodo.example`, reachable: true, alerts: [], resources: [], servers: [] });
                },
            },
        } as unknown as IntenticApi);

        watchConnections([`production`]);
        await vi.waitFor(() => expect(asked).toHaveLength(1));

        expect(asked[0]).toBe(`komodo/production/overview`);
        expect(deploymentsBadge()).toBeUndefined();

        // Same connection again: already watched, so no second round trip.
        watchConnections([`production`]);
        await nextTick();
        expect(asked).toHaveLength(1);
    });

    // The view polls the same board every 10s under its own key; the badge reading it apart asked the backend, and Komodo
    // behind it, twice for one answer.
    it(`reads the board under the view's own cache key, taking the view's fresh answer without asking again`, async () => {
        const asked: string[] = [];
        const cache = new Map<string, { readonly data: unknown; readonly at: number }>();
        bindHost({
            sandbox: cachingSandbox(cache),
            backend: {
                json: (path: string) => {
                    asked.push(path);
                    return Promise.resolve({ komodoUrl: `https://komodo.example`, reachable: true, alerts: [], resources: [], servers: [] });
                },
            },
        } as unknown as IntenticApi);
        // What the open view just read, under the key its query uses.
        const viewRead = { komodoUrl: `https://komodo.example`, reachable: false, alerts: [], resources: [], servers: [] };
        cache.set(JSON.stringify(overviewQuery(`production`).queryKey), { data: viewRead, at: Date.now() - OVERVIEW_POLL_MS / 2 });

        watchConnections([`production`]);

        await vi.waitFor(() => expect(deploymentsBadge()).toEqual({ mark: `exclamation-circle`, tone: `warning`, tooltip: `can't reach Komodo` }));
        expect(asked).toEqual([]);
        expect(overviewQuery(`production`).queryKey).toEqual([`sandbox`, `komodo-overview`, `production`]);
    });

    // 2026-12-31: the row a press was made on offered it again for a minute, until the poll next came round.
    it(`reads one board again after a press on it, past an answer just taken`, async () => {
        const asked: string[] = [];
        const agent = { stack: `web`, kind: `fix`, conversationId: `deploy-fix-web`, startedAt: 1, stance: `working`, ongoing: true, label: `Agent working`, hint: `` };
        bindHost({
            sandbox: cachingSandbox(),
            backend: {
                json: (path: string) => {
                    asked.push(path);
                    return Promise.resolve({ komodoUrl: ``, reachable: true, alerts: [], resources: [], servers: [], agents: asked.length > 1 ? [agent] : [] });
                },
            },
        } as unknown as IntenticApi);
        watchConnections([`device:z440`]);
        await vi.waitFor(() => expect(deployBoards().get(`device:z440`)?.agents).toEqual([]));

        await rereadBoard(`device:z440`);
        expect(deployBoards().get(`device:z440`)?.agents).toMatchObject([{ conversationId: `deploy-fix-web` }]);
        expect(asked).toEqual([`device/z440/overview?glance=true`, `device/z440/overview?glance=true`]);
    });
});

// One tile for every Komodo: its badge must sum what each still owes, in one tier, and say whose it is.
describe(`deploymentsBadge`, () => {
    beforeEach(resetSandboxScope);

    const down = (id: string, resource: string, ts = 2) => ({
        id,
        type: `ContainerStateChange`,
        level: `critical`,
        resolved: false,
        ts,
        resource,
        to: `exited`,
    });
    const update = (id: string, resource: string) => ({ id, type: `StackImageUpdateAvailable`, level: `ok`, resolved: false, ts: 2, resource });
    const board = (alerts: unknown[], extra: Record<string, unknown> = {}) => ({
        komodoUrl: `https://komodo.example`,
        reachable: true,
        alerts,
        resources: [],
        servers: [],
        ...extra,
    });

    const serve = async (boards: Record<string, unknown>): Promise<void> => {
        bindHost({
            sandbox: cachingSandbox(),
            backend: { json: (path: string) => Promise.resolve(boards[path.split(`/`)[1] ?? ``]) },
        } as unknown as IntenticApi);
        watchConnections(Object.keys(boards));
        // One poll reads every connection before it publishes, so the first badge already covers them all.
        await vi.waitFor(() => expect(deploymentsBadge()).toBeDefined());
    };

    it(`adds the worst tier across connections and names both`, async () => {
        await serve({
            production: board([down(`a`, `api`)]),
            staging: board([down(`b`, `web`), update(`c`, `db`)]),
        });
        expect(deploymentsBadge()).toEqual({ count: 2, tone: `danger`, tooltip: `2 needing you on production, staging` });
    });

    it(`names the one connection the trouble is on`, async () => {
        await serve({
            production: board([down(`a`, `api`)]),
            staging: board([update(`c`, `db`)]),
        });
        expect(deploymentsBadge()).toEqual({ count: 1, tone: `danger`, tooltip: `production: api exited` });
    });

    it(`keeps a single connection's words as they were`, async () => {
        await serve({ komodo: board([down(`a`, `api`)]) });
        expect(deploymentsBadge()).toEqual({ count: 1, tone: `danger`, tooltip: `api exited` });
    });

    it(`does not let reading one connection silence another`, async () => {
        await serve({
            production: board([down(`a`, `api`)]),
            staging: board([down(`b`, `web`)], { seenAt: 5 }),
        });
        expect(deploymentsBadge()).toEqual({ count: 1, tone: `danger`, tooltip: `production: api exited` });
    });

    // ---- the page open ----

    const reads = () => [...deployBoards()].map(([connection, board]) => ({ connection, board, failed: undefined }));
    /** The backend's `/seen` answers its own clock, as the daemon does. */
    const serveSeen = async (boards: Record<string, unknown>, clock: { now: number }): Promise<string[]> => {
        const stamped: string[] = [];
        bindHost({
            sandbox: cachingSandbox(),
            backend: {
                json: (path: string) => {
                    const connection = path.split(`/`)[1] ?? ``;
                    if (path.endsWith(`/seen`)) {
                        stamped.push(connection);
                        return Promise.resolve({ seenAt: clock.now });
                    }
                    return Promise.resolve(boards[connection]);
                },
            },
        } as unknown as IntenticApi);
        watchConnections(Object.keys(boards));
        await vi.waitFor(() => expect(deploymentsBadge()).toBeDefined());
        return stamped;
    };

    it(`keeps the number somebody followed while the page is open, and clears it once they leave`, async () => {
        const stamped = await serveSeen({ production: board([down(`a`, `api`)]), staging: board([]) }, { now: 10 });
        const leave = startVisit(reads());
        await vi.waitFor(() => expect(stamped).toEqual([`production`, `staging`]));
        expect(deploymentsBadge()).toMatchObject({ count: 1, tone: `danger` });

        leave();
        await vi.waitFor(() => expect(deploymentsBadge()).toBeUndefined());
        // Once on arriving, once on leaving: what broke while the page was open was on it.
        expect(stamped).toHaveLength(4);
    });

    it(`takes a board read before the stamp for what it is on the next visit`, async () => {
        await serveSeen({ production: board([down(`a`, `api`)]) }, { now: 10 });
        startVisit(reads())();
        await vi.waitFor(() => expect(deploymentsBadge()).toBeUndefined());
        const [first] = reads();
        expect(first?.board.seenAt).toBeUndefined();
        expect(first === undefined ? undefined : seenOf(first.connection, first.board)).toBe(10);
    });

    it(`does not let a page opened beside the first end its visit`, async () => {
        await serveSeen({ production: board([down(`a`, `api`)]) }, { now: 10 });
        const leave = startVisit(reads());
        startVisit(reads())();
        await nextTick();
        expect(deploymentsBadge()).toMatchObject({ count: 1 });
        leave();
        await vi.waitFor(() => expect(deploymentsBadge()).toBeUndefined());
    });

    it(`stamps nothing for a visit the sandbox was switched away from`, async () => {
        const stamped = await serveSeen({ production: board([down(`a`, `api`)]) }, { now: 10 });
        const leave = startVisit(reads());
        await vi.waitFor(() => expect(stamped).toHaveLength(1));
        resetSandboxScope();
        leave();
        await nextTick();
        expect(stamped).toHaveLength(1);
    });

    it(`counts what the open page has just read, before its own next poll, and names a computer by its name`, async () => {
        await serveSeen({ staging: board([down(`a`, `api`)]), "device:z440": board([]) }, { now: 10 });
        const [staging] = reads();
        tellBoards([{ connection: `device:z440`, board: staging?.board }, { connection: `staging`, board: undefined }]);
        expect(deploymentsBadge()).toMatchObject({ count: 2, tooltip: `2 needing you on staging, z440` });
    });

    it(`is the number the page's own parts add up to`, async () => {
        const update3 = [update(`c`, `db`), update(`d`, `db`), update(`e`, `cache`)];
        const stackOf = (name: string) => ({ kind: `stack`, id: name, name, state: `running`, server: `s`, updateAvailable: false, services: [], url: `` });
        const servers = [{ id: `s`, name: `s`, state: `ok`, url: `` }];
        const cases = [
            { production: board([down(`a`, `api`), ...update3], { resources: [`api`, `db`, `cache`].map(stackOf), servers }), staging: board([down(`b`, `gone`)]) },
            { production: board(update3, { resources: [`db`, `cache`].map(stackOf), servers }), staging: board([]) },
        ];
        for (const [index, boards] of cases.entries()) {
            resetSandboxScope();
            await serve(boards);
            const estate = estateOf({ reads: reads(), environments: [], manifestErrors: [], inProject: () => true, seenOf });
            const tile = deploymentsBadge();
            const row = index === 0 ? needsBadge(estate) : updatesBadge(estate);
            expect({ count: row?.count, tone: row?.tone }).toEqual({ count: 2, tone: index === 0 ? `danger` : `info` });
            expect({ count: tile?.count, tone: tile?.tone }).toEqual({ count: row?.count, tone: row?.tone });
            const parts = [...estate.machines.map((machine) => machineBadge(wholeOf(machine))), { count: estate.looseNews.length, tone: tile?.tone }];
            expect(parts.filter((part) => part?.tone === tile?.tone).reduce((sum, part) => sum + (part?.count ?? 0), 0)).toBe(tile?.count);
        }
    });
});
