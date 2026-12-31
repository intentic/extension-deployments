import { connectionRoutes, type DeployOverviewResponse, DeploySeenResponseSchema, deviceOf, isDeviceConnection } from "./contract";
import type { ViewBadge } from "@intentic/extension-api";
import { sandboxPoll, sandboxRef, sandboxScopeGuard, sandboxValue } from "@intentic/extension-api";
import { toRaw } from "vue";
import { badgeOf } from "./badge";
import { type Incident, newsOf, topTier } from "./incidents";
import { host } from "./host";
import { OVERVIEW_POLL_MS, overviewQuery } from "./overviewQuery";

// Rail badge source: module state owned by activate(), not the view, so it updates even while nobody is looking at
// Deployments. Polled per connection, since a sandbox can hold multiple Komodo capabilities; the one rail tile sums them
// (deploymentsBadge).

// Not a sandboxRef: written from inside the render computed, so a reactive ref here would self-loop.
const watched = sandboxValue<readonly string[]>(() => []);

// Accumulates onto `previous`: one unreachable Komodo must not clear another's last-known board. Each board is read
// through the host's cache under the view's own key (overviewQuery.ts): while the view is open and polling every
// OVERVIEW_POLL_MS, an answer younger than that is taken as it stands, so the badge never asks a second time for what the
// view has just read, and a read made here while the view is closed is the one it opens on.
const {
    state: boards,
    start: startDeployAttention,
    refresh,
} = sandboxPoll({
    host,
    everyMs: 60_000,
    immediate: false,
    initial: () => new Map<string, DeployOverviewResponse>(),
    read: async (api, previous) => {
        const next = new Map(previous);
        for (const capability of watched.value) {
            try {
                next.set(capability, await api.sandbox.fetch({ ...overviewQuery(capability, { glance: true }), staleTime: OVERVIEW_POLL_MS }));
            } catch {
                // Failed fetch: this connection keeps its last known board.
            }
        }
        return next;
    },
});

export { startDeployAttention };

/** Each connection's last known board, as the badge read it. Reactive. */
export const deployBoards = (): ReadonlyMap<string, DeployOverviewResponse> => boards.value;

interface Read {
    readonly connection: string;
    readonly board: DeployOverviewResponse | undefined;
}

/** What the open page has just read, so the tile and the page never show two different numbers. */
export const tellBoards = (reads: readonly Read[]): void => {
    boards.value = new Map([...boards.value, ...reads.flatMap(({ connection, board }) => (board === undefined ? [] : [[connection, board] as const]))]);
};

/** One connection's board read again at once, for a press that put an agent on it: neither the minute's poll, which asks
 *  every connection in turn, nor an answer from before the press. */
export const rereadBoard = async (connection: string): Promise<void> => {
    const current = sandboxScopeGuard();
    const board = await host().sandbox.fetch({ ...overviewQuery(connection, { glance: true }), staleTime: 0 }).catch(() => undefined);
    if (board !== undefined && current()) {
        tellBoards([{ connection, board }]);
        // A poll under way may have read this board before the press, and would put that back.
        refresh();
    }
};

// Called from detect(), the host's per-facts-poll callback; the only place that knows which Komodo capabilities are
// connected.
export const watchConnections = (capabilities: readonly string[]): void => {
    const added = capabilities.filter((capability) => !watched.value.includes(capability));
    watched.value = capabilities;
    // A newly connected Komodo should badge immediately, not after a full poll interval.
    if (added.length > 0) {
        refresh();
    }
};

// What a badge calls a connection it can't reach: Komodo by name only when there are several, a computer by its own.
const unreachableName = (connection: string): string => {
    if (isDeviceConnection(connection)) {
        return deviceOf(connection);
    }
    return watched.value.filter((watchedConnection) => !isDeviceConnection(watchedConnection)).length > 1 ? `Komodo ${connection}` : `Komodo`;
};

// ---- when the reader last looked --------------------------------------------------------------------------------------

// The marks this browser has stamped, over what a board says: a board read before a stamp still carries the older mark.
const stamps = sandboxRef<ReadonlyMap<string, number>>(() => new Map());

/** The page while it is open: each connection's mark as it was when the reader arrived. */
interface Visit {
    readonly seen: ReadonlyMap<string, number | undefined>;
}
const visit = sandboxRef<Visit | undefined>(() => undefined);

/**
 * When the reader last looked at a connection. While the page is open that is their last visit, not this one: arriving
 * used to clear the badge on the spot, so the number somebody had just followed was gone before the page could show them
 * what it counted. Reactive.
 */
export const seenOf = (connection: string, board: DeployOverviewResponse): number | undefined => {
    if (visit.value?.seen.has(connection) === true) {
        return visit.value.seen.get(connection);
    }
    const stamped = stamps.value.get(connection);
    return stamped === undefined ? board.seenAt : Math.max(stamped, board.seenAt ?? 0);
};

// Stamps the read state daemon-side, so another browser's badge clears too, and here at once instead of at the next poll.
const markSeen = async (connection: string): Promise<void> => {
    try {
        const api = host();
        if (!api.sandbox.reachable()) {
            return;
        }
        const { seenAt } = DeploySeenResponseSchema.parse(await api.backend.json(`${connectionRoutes(connection)}/seen`, { method: `POST` }));
        stamps.value = new Map(stamps.value).set(connection, seenAt);
    } catch {
        // Best-effort: a failed write only means the badge returns on the next poll.
    }
};

/**
 * The page opened on these boards. Everything on them is stamped as seen, and what was new stays marked, on the rail and on
 * the page alike, until the returned function ends the visit. That stamps once more: what broke while the page was open
 * was on it. A second page opened beside the first shares its visit.
 */
export const startVisit = (reads: readonly Read[]): (() => void) => {
    if (visit.value !== undefined) {
        return () => undefined;
    }
    const mine: Visit = { seen: new Map(reads.flatMap(({ connection, board }) => (board === undefined ? [] : [[connection, seenOf(connection, board)] as const]))) };
    const stamp = async (): Promise<unknown> => Promise.all(reads.map(async ({ connection }) => markSeen(connection)));
    visit.value = mine;
    void stamp();
    // A sandbox switched meanwhile has emptied the visit, and its connections are not this one's to stamp.
    const open = (): boolean => toRaw(visit.value) === mine;
    return () => {
        if (open()) {
            void stamp().finally(() => {
                if (open()) {
                    visit.value = undefined;
                }
            });
        }
    };
};

// ---- the tile ---------------------------------------------------------------------------------------------------------

// The one tile's badge over every connected Komodo. Still one number of one tier: the worst tier unseen anywhere, counted
// across connections, so two estates' outages add up while an update on staging never inflates production's "down".
// With several connections the tooltip names which one, since the view it opens lists them all.
export const deploymentsBadge = (): ViewBadge | undefined => {
    const connections = watched.value;
    const news: { readonly capability: string; readonly incident: Incident }[] = [];
    const away: string[] = [];
    let deploying = 0;
    for (const capability of connections) {
        const board = boards.value.get(capability);
        if (board === undefined) {
            continue;
        }
        const seenAt = seenOf(capability, board);
        if (!board.reachable) {
            // Seen-gated, so it stops once the view has been opened. Nothing is said to be deploying either: the last known
            // board is a memory, and a deploy it remembers may well be over.
            if (seenAt === undefined) {
                away.push(unreachableName(capability));
            }
            continue;
        }
        // `deploying` alone: Komodo's `running` is a container that is UP, the resting state of a healthy board, and a
        // mark lit by that would never go out. Not seen-gated, since it clears itself when the deploy lands.
        deploying += board.resources.filter((resource) => resource.state === `deploying`).length;
        news.push(...newsOf(board.alerts, seenAt).map((incident) => ({ capability, incident })));
    }
    const badge = badgeOf({ news: news.map((entry) => entry.incident), away, deploying });
    if (badge?.count === undefined || connections.length < 2) {
        return badge;
    }
    const top = new Set(topTier(news.map((entry) => entry.incident)));
    const owners = [...new Set(news.filter((entry) => top.has(entry.incident)).map(({ capability }) => (isDeviceConnection(capability) ? deviceOf(capability) : capability)))];
    return { ...badge, tooltip: owners.length === 1 ? `${owners[0]}: ${badge.tooltip}` : `${badge.tooltip} on ${owners.join(`, `)}` };
};
