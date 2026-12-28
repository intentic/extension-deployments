import { connectionRoutes, type DeployOverviewResponse, DeploySeenResponseSchema, deviceOf, isDeviceConnection } from "./contract";
import type { ViewBadge } from "@intentic/extension-api";
import { sandboxPoll, sandboxValue } from "@intentic/extension-api";
import { type Incident, incidents, incidentTooltip, topTier, unseenIncidents } from "./incidents";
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

// The one tile's badge over every connected Komodo. Still one number of one tier: the worst tier unseen anywhere, counted
// across connections, so two estates' outages add up while an update on staging never inflates production's "down".
// With several connections the tooltip names which one, since the view it opens lists them all.
export const deploymentsBadge = (): ViewBadge | undefined => {
    const connections = watched.value;
    const several = connections.length > 1;
    const named = (capability: string, text: string): string => (several ? `${capability}: ${text}` : text);
    const unseen: { readonly capability: string; readonly incident: Incident }[] = [];
    const unreachable: string[] = [];
    let deploying = 0;
    for (const capability of connections) {
        const board = boards.value.get(capability);
        if (board === undefined) {
            continue;
        }
        if (!board.reachable) {
            // A `warning` mark below, never `danger`: a network blip reading as "production is down" would burn the rail's
            // one truly urgent colour. Seen-gated, so it stops once the view has been opened. Nothing is said to be
            // deploying either: the last known board is a memory, and a deploy it remembers may well be over.
            if (board.seenAt === undefined) {
                unreachable.push(capability);
            }
            continue;
        }
        // `deploying` alone: Komodo's `running` is a container that is UP, the resting state of a healthy board, and a
        // mark lit by that would never go out. Not seen-gated, since it clears itself when the deploy lands, and kept
        // beside an incident: "the fix is already going out" is what the reader of a red board wants to know.
        deploying += board.resources.filter((resource) => resource.state === `deploying`).length;
        for (const incident of unseenIncidents(incidents(board.alerts), board.seenAt)) {
            unseen.push({ capability, incident });
        }
    }
    const running = deploying === 0 ? undefined : `${deploying} deploying`;
    const top = new Set(topTier(unseen.map((entry) => entry.incident)));
    const shown = unseen.filter((entry) => top.has(entry.incident));
    if (shown.length === 0) {
        if (unreachable.length > 0) {
            return { mark: `exclamation-circle`, tone: `warning`, tooltip: `can't reach ${unreachable.map(unreachableName).join(`, `)}` };
        }
        return running === undefined ? undefined : { running };
    }
    const owners = [...new Set(shown.map((entry) => entry.capability))];
    const [owner] = owners;
    const tooltip = incidentTooltip(shown.map((entry) => entry.incident));
    return {
        count: shown.length,
        tone: shown[0]?.incident.tone ?? `info`,
        tooltip: owners.length === 1 && owner !== undefined ? named(owner, tooltip) : `${tooltip} on ${owners.join(`, `)}`,
        ...(running === undefined ? {} : { running }),
    };
};

// Stamps read state daemon-side and folds the answer into the local board, so the badge clears immediately instead of
// at the next poll.
export const markDeploymentsSeen = async (capability: string): Promise<void> => {
    try {
        const api = host();
        if (!api.sandbox.reachable()) {
            return;
        }
        const { seenAt } = DeploySeenResponseSchema.parse(
            await api.backend.json(`${connectionRoutes(capability)}/seen`, { method: `POST` }),
        );
        const board = boards.value.get(capability);
        if (board !== undefined) {
            boards.value = new Map(boards.value).set(capability, { ...board, seenAt });
        }
    } catch {
        // Best-effort: a failed write only means the badge returns on the next poll.
    }
};
