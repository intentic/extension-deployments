import type { ExtensionServerApi } from "@intentic/extension-api";
import { z } from "zod";
import { type JsonDoc, stateDoc } from "./engine/doc.js";

// The board's seen marks and repo→stack links for both kinds of connection (`komodo.json` in the extension's state
// directory). Keyed by capability id: two connections are two separate acts of reading, so staging must not silence
// production. A file this version cannot read is left as it is and a change to it is refused, never written over: until
// 2026-12-24 it read as empty and the next change wrote that back, which cost the owner every link.

const KomodoStateSchema = z.object({
    seenAt: z.record(z.string(), z.number()),
    // capability → (repo → stack); nested so reading one connection's links is a lookup, not a scan.
    links: z.record(z.string(), z.record(z.string(), z.string())).default({}),
});
export type KomodoState = z.infer<typeof KomodoStateSchema>;

export interface KomodoStore {
    // One read of the file for everything the overview needs. No seenAt until this connection's first visit.
    readonly overview: (connection: string) => Promise<{ seenAt?: number; links: Record<string, string> }>;
    readonly markSeen: (capability: string, at: number) => Promise<void>;
    // The owner's repo → stack decisions for one connection. Empty until they link something.
    readonly links: (capability: string) => Promise<Record<string, string>>;
    // An empty `stack` clears the link, whether unlinking or replacing one that no longer exists.
    readonly link: (capability: string, repo: string, stack: string) => Promise<void>;
    // Every connection's links at once, for the agent's view of what deploys where.
    readonly allLinks: () => Promise<Record<string, Record<string, string>>>;
}

export const emptyKomodoState = (): KomodoState => ({ seenAt: {}, links: {} });
export const komodoDoc = (api: Pick<ExtensionServerApi, "document">): JsonDoc<KomodoState> => stateDoc(api, "komodo.json", KomodoStateSchema, emptyKomodoState);

export const komodoStore = (doc: JsonDoc<KomodoState>): KomodoStore => ({
    overview: async (connection) => {
        const { seenAt, links } = await doc.read();
        return { ...(seenAt[connection] === undefined ? {} : { seenAt: seenAt[connection] }), links: links[connection] ?? {} };
    },
    markSeen: async (capability, at) => {
        await doc.update((state) => ({ ...state, seenAt: { ...state.seenAt, [capability]: at } }));
    },
    links: async (capability) => (await doc.read()).links[capability] ?? {},
    allLinks: async () => (await doc.read()).links,
    link: async (capability, repo, stack) => {
        await doc.update((state) => {
            const forCapability = { ...state.links[capability] };
            if (stack === "") {
                delete forCapability[repo];
            } else {
                forCapability[repo] = stack;
            }
            return { ...state, links: { ...state.links, [capability]: forCapability } };
        });
    },
});
