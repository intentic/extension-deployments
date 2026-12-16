import type { IntenticApi } from "@intentic/extension-api";
import { deviceOf, isDeviceConnection } from "./contract";

// `api.chat.launchAgent`: the agents board opens at the press with a card standing in for the agent while `start` runs,
// hands over to the agent's own card once `start` answers with its conversation, and says a refusal on that card, or as
// a toast once the reader has left the board, before throwing it back. The host has it since protocol 2.39.0 and this
// manifest's `engines` (^2.53.0) keeps the extension off any host without it, but the @intentic/extension-api this
// package is pinned to (1.363.0, protocol 2.34.0) predates it, so it is typed here exactly as the published API
// declares it, until the pin moves.

export interface AgentLaunchCard {
    // The title the agent's own card will wear, so one card hands over to the other.
    readonly title: string;
    // What the start is waiting on, in a few words; the card counts the seconds beside it.
    readonly note?: string | undefined;
}

type ChatWithLaunch = IntenticApi[`chat`] & {
    launchAgent<T extends { readonly conversationId: string }>(card: AgentLaunchCard, start: () => Promise<T>): Promise<T>;
};

export const launchAgent = <T extends { readonly conversationId: string }>(api: IntenticApi, card: AgentLaunchCard, start: () => Promise<T>): Promise<T> =>
    (api.chat as ChatWithLaunch).launchAgent(card, start);

// The cards a press here stands in with, titled as the backend titles the agent it starts (server.ts for a Komodo,
// device-board.ts for a computer), so the stand-in and the agent's own card read as one.
export const fixCard = (connection: string, resource: { readonly name: string }): AgentLaunchCard =>
    isDeviceConnection(connection)
        ? { title: `Fix ${resource.name} on ${deviceOf(connection)}`, note: `Reading its logs` }
        : { title: `Fix deployment: ${resource.name}`, note: `Reading its logs` };

export const environmentCard = (connection: string, stack: string): AgentLaunchCard => ({
    title: `Environment for ${stack} on ${deviceOf(connection)}`,
    note: `Reading where it runs`,
});
