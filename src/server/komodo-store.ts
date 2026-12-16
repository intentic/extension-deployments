import { mkdir, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { extensionRuntimeDir } from "@intentic/sandbox-contract";
import { z } from "zod";
import { type DeployAgent, DeployAgentSchema } from "../contract.js";
import { readStateFile } from "./state-file.js";

// Persisted seenAt, repo→stack links and recent conversations for both kinds of connection.
// Keyed by capability id: two connections are two separate acts of reading, so staging must not silence production.
// Tolerant read (a mangled file reads as empty), one write queue, atomic rename.

const KomodoStateSchema = z.object({
    seenAt: z.record(z.string(), z.number()),
    // capability → (repo → stack); nested so reading one connection's links is a lookup, not a scan.
    links: z.record(z.string(), z.record(z.string(), z.string())).default({}),
    agents: z.record(z.string(), z.array(DeployAgentSchema)).default({}).catch({}),
});
type KomodoState = z.infer<typeof KomodoStateSchema>;

const EMPTY: KomodoState = { seenAt: {}, links: {}, agents: {} };
const AGENT_WINDOW_MS = 2 * 60 * 60_000;

const recent = (agents: DeployAgent[], now: number): DeployAgent[] => agents.filter((agent) => agent.startedAt >= now - AGENT_WINDOW_MS);

export interface KomodoStore {
    // One read of the file for everything the overview needs. No seenAt until this connection's first visit.
    readonly overview: (connection: string, now: number) => Promise<{ seenAt?: number; links: Record<string, string>; agents: DeployAgent[] }>;
    readonly markSeen: (capability: string, at: number) => Promise<void>;
    readonly rememberAgent: (connection: string, agent: DeployAgent) => Promise<void>;
    // The owner's repo → stack decisions for one connection. Empty until they link something.
    readonly links: (capability: string) => Promise<Record<string, string>>;
    // An empty `stack` clears the link, whether unlinking or replacing one that no longer exists.
    readonly link: (capability: string, repo: string, stack: string) => Promise<void>;
    // Every connection's links at once, for the agent's view of what deploys where.
    readonly allLinks: () => Promise<Record<string, Record<string, string>>>;
}

// In the extension's own state directory (`api.stateDir`), which the daemon keys by `publisher.name`.
export const komodoStorePath = (stateDir: string): string => join(stateDir, "komodo.json");
// Where it lived before that directory existed: a bare-name folder the daemon moves into the state directory. One it has
// not moved yet is still read, until the first write lands in the new place (state-file.ts).
export const legacyKomodoStorePath = (workspaceRoot: string): string => join(workspaceRoot, extensionRuntimeDir("deployments"), "komodo.json");

export const fileKomodoStore = (path: string, legacy?: string): KomodoStore => {
    const read = async (): Promise<KomodoState> => {
        try {
            const text = await readStateFile(path, legacy);
            return text === undefined ? EMPTY : (KomodoStateSchema.safeParse(JSON.parse(text)).data ?? EMPTY);
        } catch {
            return EMPTY;
        }
    };
    // One queue for every mutation: read-modify-write races are the only way this file loses data.
    let queue: Promise<unknown> = Promise.resolve();
    const update = (mutate: (state: KomodoState) => KomodoState): Promise<void> => {
        const next = queue.then(async () => {
            const state = mutate(await read());
            await mkdir(dirname(path), { recursive: true });
            const staging = `${path}.tmp`;
            await writeFile(staging, `${JSON.stringify(state, undefined, 4)}\n`);
            await rename(staging, path);
        });
        // The queue survives a failed write (the next update still runs); the failure still reaches the caller.
        queue = next.catch(() => {});
        return next;
    };
    return {
        overview: async (connection, now) => {
            const state = await read();
            const seenAt = state.seenAt[connection];
            return {
                ...(seenAt === undefined ? {} : { seenAt }),
                links: state.links[connection] ?? {},
                agents: recent(state.agents[connection] ?? [], now),
            };
        },
        markSeen: (capability, at) => update((state) => ({ ...state, seenAt: { ...state.seenAt, [capability]: at } })),
        rememberAgent: (connection, agent) =>
            update((state) => {
                const agents: KomodoState["agents"] = {};
                for (const [key, entries] of Object.entries(state.agents)) {
                    const kept = recent(entries, agent.startedAt);
                    if (kept.length > 0) {
                        agents[key] = kept;
                    }
                }
                agents[connection] = [agent, ...(agents[connection] ?? [])];
                return { ...state, agents };
            }),
        links: async (capability) => (await read()).links[capability] ?? {},
        allLinks: async () => (await read()).links,
        link: (capability, repo, stack) =>
            update((state) => {
                const forCapability = { ...state.links[capability] };
                if (stack === "") {
                    delete forCapability[repo];
                } else {
                    forCapability[repo] = stack;
                }
                return { ...state, links: { ...state.links, [capability]: forCapability } };
            }),
    };
};
