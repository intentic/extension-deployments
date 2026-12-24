import type { ExtensionServerApi } from "@intentic/extension-api";
import { z } from "zod";
import { DeployAlertSchema, DeployStateSchema } from "../contract.js";
import { type JsonDoc, stateDoc } from "./engine/doc.js";
import { EMPTY_MEMORY, type NativeMemory } from "./native-overview.js";

// What a device board remembers between reads (native-overview.ts's NativeMemory): each stack's last state and the alert
// log made from its moves, per connection, in `native.json` beside komodo.json. Seen marks and repo→stack links stay in
// the Komodo store, keyed by the `device:<id>` connection, so both boards keep them alike.

const MemorySchema = z.object({
    states: z.record(z.string(), DeployStateSchema),
    alerts: z.array(DeployAlertSchema),
});
const NativeStateSchema = z.object({ memory: z.record(z.string(), MemorySchema) });
export type NativeState = z.infer<typeof NativeStateSchema>;

export interface NativeStore {
    readonly memory: (connection: string) => Promise<NativeMemory>;
    readonly remember: (connection: string, memory: NativeMemory) => Promise<void>;
}

export const nativeDoc = (api: Pick<ExtensionServerApi, "document">): JsonDoc<NativeState> => stateDoc(api, "native.json", NativeStateSchema, () => ({ memory: {} }));

export const nativeStore = (doc: JsonDoc<NativeState>): NativeStore => ({
    memory: async (connection) => (await doc.read()).memory[connection] ?? EMPTY_MEMORY,
    remember: async (connection, { states, alerts }) => {
        await doc.update((state) => ({ memory: { ...state.memory, [connection]: { states: { ...states }, alerts: [...alerts] } } }));
    },
});
