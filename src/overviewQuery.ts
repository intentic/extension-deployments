import type { HostQuery } from "@intentic/extension-api";
import { connectionRoutes, type DeployOverviewResponse, DeployOverviewResponseSchema, isDeviceConnection } from "./contract";
import { host } from "./host";

// One connection's board, under the one cache key the view and the rail badge both read it by, so a badge poll while the
// view is open takes the view's answer rather than asking the backend (and Komodo, or the computer) a second time, and an
// open after a badge poll starts from the badge's answer.

// How often the open view reads the board: fast, for someone watching a deploy land. The badge, slower on its own, takes
// an answer younger than this from the cache.
export const OVERVIEW_POLL_MS = 10_000;

// `glance` is the badge's read, which draws no sandboxes: a computer's are then not asked for again (contract.ts).
export const overviewQuery = (capability: string, { glance = false }: { glance?: boolean } = {}): HostQuery<DeployOverviewResponse> => ({
    queryKey: host().sandbox.key(`komodo-overview`, capability),
    queryFn: async (): Promise<DeployOverviewResponse> =>
        DeployOverviewResponseSchema.parse(await host().backend.json(`${connectionRoutes(capability)}/overview${glance && isDeviceConnection(capability) ? `?glance=true` : ``}`)),
});
