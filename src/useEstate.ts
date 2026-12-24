import { errorMessage } from "@intentic/base/errors";
import { useQueryClient } from "@tanstack/vue-query";
import { computed, type Ref } from "vue";
import {
    connectionRoutes,
    type DeployAction,
    type DeployLogsResponse,
    DeployLogsResponseSchema,
    type DeployResource,
    type EnvironmentRecordsResponse,
    EnvironmentRecordsResponseSchema,
    type PipelinesResponse,
    PipelinesResponseSchema,
    type StackConfig,
    StackConfigSchema,
    type StackDiff,
    StackDiffSchema,
    type StackFile,
    StackFileSchema,
    type StackFiles,
    StackFilesSchema,
    type StackStats,
    StackStatsSchema,
} from "./contract";
import type { BoardRead } from "./estate";
import { host } from "./host";
import { OVERVIEW_POLL_MS, overviewQuery } from "./overviewQuery";

// THE ESTATE'S READS: every connection's board at once (each under the key the rail badge reads it by, so neither asks
// twice), the deploy records in the changes' window, the pipelines, and what the inspector reads of the one stack it has
// open. Every read goes through `api.sandbox.query`, so the view draws its wait and its failure with <Await>.

const post = (payload: Readonly<Record<string, unknown>>): RequestInit => ({
    method: `POST`,
    headers: { "content-type": `application/json` },
    body: JSON.stringify(Object.fromEntries(Object.entries(payload).filter(([, value]) => value !== undefined))),
});

const ESTATE_KEY = `deploy-estate`;

/** Every connection's board, read together; one that fails keeps its own failure and the rest still draw. */
export function useEstateBoards(connections: Ref<readonly string[]>) {
    const api = host();
    const queryClient = useQueryClient();
    const queryKey = computed(() => api.sandbox.key(ESTATE_KEY, ...connections.value));
    const { query, loaded } = api.sandbox.query({
        queryKey,
        queryFn: async (): Promise<BoardRead[]> =>
            Promise.all(
                connections.value.map(async (connection): Promise<BoardRead> => {
                    try {
                        // Shared with the rail's badge under the board's own key; a fresh answer every poll here.
                        const board = await api.sandbox.fetch({ ...overviewQuery(connection), staleTime: OVERVIEW_POLL_MS / 2 });
                        return { connection, board, failed: undefined };
                    } catch (error) {
                        return { connection, board: undefined, failed: errorMessage(error) };
                    }
                }),
            ),
        refetchInterval: OVERVIEW_POLL_MS,
    });
    const refresh = async (connection?: string): Promise<void> => {
        for (const each of connection === undefined ? connections.value : [connection]) {
            await queryClient.invalidateQueries({ queryKey: overviewQuery(each).queryKey });
        }
        await queryClient.invalidateQueries({ queryKey: queryKey.value });
    };
    return { loaded, reads: computed(() => query.data.value ?? []), refresh };
}

/** A press on a raw stack (Komodo's or a computer's): answers once started; the next read shows where it went. */
export const actOn = async (connection: string, resource: DeployResource, action: DeployAction): Promise<void> => {
    await host().backend.json(`${connectionRoutes(connection)}/action`, post({ kind: resource.kind, id: resource.id, action }));
};

export const linkRepo = async (connection: string, repo: string, stack: string): Promise<void> => {
    await host().backend.json(`${connectionRoutes(connection)}/link`, post({ repo, stack }));
};

export const deployRepo = async (connection: string, input: { repo: string; stack: string }): Promise<void> => {
    await host().backend.json(`${connectionRoutes(connection)}/deploy`, post(input));
};

/** Every managed deploy record of the last `windowMs`, for the list of changes. */
export function useRecordsWithin(windowMs: () => number, enabled: () => boolean) {
    const api = host();
    const { loaded, query } = api.sandbox.query({
        // Under the environments' key, so a press that invalidates them redraws the changes as well. Named by the window's
        // length, its start worked out as each read goes out: a key holding the start is a new entry every minute, an
        // empty list until it answers and the whole window's records kept once more each time.
        queryKey: computed(() => [...api.sandbox.key(`deploy-environments`), `within`, String(windowMs())]),
        queryFn: async (): Promise<EnvironmentRecordsResponse> =>
            EnvironmentRecordsResponseSchema.parse(await api.backend.json(`environments/records?since=${Math.floor((Date.now() - windowMs()) / 60_000) * 60_000}`)),
        enabled,
        refetchInterval: 30_000,
    });
    return { loaded, records: computed(() => query.data.value?.records ?? []) };
}

export function usePipelines(enabled: () => boolean) {
    const api = host();
    const { loaded } = api.sandbox.query({
        queryKey: computed(() => [...api.sandbox.key(`deploy-environments`), `pipelines`]),
        queryFn: async (): Promise<PipelinesResponse> => PipelinesResponseSchema.parse(await api.backend.json(`environments/pipelines`)),
        enabled,
        refetchInterval: 30_000,
    });
    return loaded;
}

// ---- inside one stack -----------------------------------------------------------------------------------------------

export interface StackRef {
    readonly connection: string;
    readonly stack: string;
}

const inspectRead = <T>(ref: StackRef, what: string, body: Readonly<Record<string, unknown>>, parse: (value: unknown) => T) => async (): Promise<T> =>
    parse(await host().backend.json(`${connectionRoutes(ref.connection)}/${what}`, post({ stack: ref.stack, ...body })));

// An open log follows the container, like a terminal; a closed one is not read at all.
const LOG_POLL_MS = 5_000;

/** One resource's log tail, read and followed while its tab shows it. */
export function useResourceLogs(connection: () => string, resource: () => DeployResource) {
    const api = host();
    const { loaded } = api.sandbox.query({
        queryKey: computed(() => api.sandbox.key(`komodo-logs`, connection(), resource().kind, resource().id)),
        queryFn: async (): Promise<DeployLogsResponse> =>
            DeployLogsResponseSchema.parse(await api.backend.json(`${connectionRoutes(connection())}/logs`, post({ kind: resource().kind, id: resource().id }))),
        refetchInterval: LOG_POLL_MS,
    });
    return loaded;
}

/** The open stack's live figures, a sample every five seconds while the inspector shows it. */
export function useStackStats(ref: () => StackRef | undefined) {
    const api = host();
    const { loaded, query } = api.sandbox.query({
        queryKey: computed(() => api.sandbox.key(`deploy-stats`, ref()?.connection ?? ``, ref()?.stack ?? ``)),
        queryFn: (): Promise<StackStats> => {
            const at = ref();
            if (at === undefined) {
                throw new Error(`no stack is open`);
            }
            return inspectRead(at, `stats`, {}, (value) => StackStatsSchema.parse(value))();
        },
        enabled: () => ref() !== undefined,
        refetchInterval: 5_000,
        retry: false,
    });
    return { loaded, stats: computed(() => query.data.value) };
}

export function useStackConfig(ref: () => StackRef, enabled: () => boolean) {
    const api = host();
    const { loaded } = api.sandbox.query({
        queryKey: computed(() => api.sandbox.key(`deploy-config`, ref().connection, ref().stack)),
        queryFn: (): Promise<StackConfig> => inspectRead(ref(), `config`, {}, (value) => StackConfigSchema.parse(value))(),
        enabled,
        retry: false,
    });
    return loaded;
}

export function useStackFiles(ref: () => StackRef & { readonly service: string; readonly path: string }, enabled: () => boolean) {
    const api = host();
    const { loaded } = api.sandbox.query({
        queryKey: computed(() => api.sandbox.key(`deploy-files`, ref().connection, ref().stack, ref().service, ref().path)),
        queryFn: (): Promise<StackFiles> => inspectRead(ref(), `files`, { service: ref().service, path: ref().path }, (value) => StackFilesSchema.parse(value))(),
        enabled,
        retry: false,
    });
    return loaded;
}

export function useStackFile(ref: () => StackRef & { readonly service: string; readonly path: string }, enabled: () => boolean) {
    const api = host();
    const { loaded } = api.sandbox.query({
        queryKey: computed(() => api.sandbox.key(`deploy-file`, ref().connection, ref().stack, ref().service, ref().path)),
        queryFn: (): Promise<StackFile> => inspectRead(ref(), `file`, { service: ref().service, path: ref().path }, (value) => StackFileSchema.parse(value))(),
        enabled,
        retry: false,
    });
    return loaded;
}

export function useStackDiff(ref: () => StackRef & { readonly service: string }, enabled: () => boolean) {
    const api = host();
    const { loaded, query } = api.sandbox.query({
        queryKey: computed(() => api.sandbox.key(`deploy-diff`, ref().connection, ref().stack, ref().service)),
        queryFn: (): Promise<StackDiff> => inspectRead(ref(), `diff`, { service: ref().service }, (value) => StackDiffSchema.parse(value))(),
        enabled,
        retry: false,
    });
    return { loaded, diff: computed(() => query.data.value) };
}
