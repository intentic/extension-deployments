import type { AgentLaunchCard } from "@intentic/extension-api";
import type { AgentRunPicker } from "@intentic/extension-ui";
import { runPickOf } from "@intentic/sandbox-contract/schemas/agent";
import { rereadBoard } from "./attention";
import { type AgentPress, connectionRoutes, DeployFixResponseSchema, deviceOf, type DeployResource, isDeviceConnection } from "./contract";
import { host } from "./host";

// The two presses that put an agent on a stack, behind the agents board's launch card (`api.chat.launchAgent`): the board
// opens at the press, the card hands over to the agent's own, or to the one already on it, and a refusal is said there, or
// as a toast once the reader has left. So nothing is said here a second time, and each press names its connection as it was
// when pressed, never as the route reads once the reader is on the board.

const launch = async (card: AgentLaunchCard, connection: string, route: string, body: Readonly<Record<string, unknown>>): Promise<void> => {
    await host()
        .chat.launchAgent(card, async () =>
            DeployFixResponseSchema.parse(
                await host().backend.json(`${connectionRoutes(connection)}/${route}`, {
                    method: `POST`,
                    headers: { "content-type": `application/json` },
                    body: JSON.stringify(body),
                }),
            ),
        )
        .catch(() => undefined);
    // Off the press's own wait: the row it was made on says who is on the stack as soon as the board does.
    void rereadBoard(connection);
};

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

/** What the run button asks: the caret's pick (the job's own model too, for a booked run), its verb and its booking. The
 *  button goes back to the job's setup, so the next press inherits none of it. */
export const pressOf = (picker: AgentRunPicker): AgentPress => {
    const booking = picker.booking.value;
    const model = picker.model.value;
    const named = picker.overridden.value || (booking !== undefined && model.model !== ``);
    const press: AgentPress = { ...(named ? { pick: runPickOf(model) } : {}), mode: picker.resume.value, ...booking };
    picker.clear();
    return press;
};

/** Puts an agent on a resource, seeded with its state and log; `lines` the reader picked are asked about first. */
export const startFix = (connection: string, { resource, press, lines }: { resource: Pick<DeployResource, `kind` | `id` | `name`>; press: AgentPress; lines?: string | undefined }): Promise<void> =>
    launch(fixCard(connection, resource), connection, `fix`, { ...press, kind: resource.kind, id: resource.id, lines: lines?.slice(0, 20_000) });

/** Device boards: an agent that fills a stack's `.env` from the stored secrets, on the model the button said. */
export const startEnvironment = (connection: string, { stack, repo, press }: { stack: string; repo?: string | undefined; press: AgentPress }): Promise<void> =>
    launch(environmentCard(connection, stack), connection, `environment`, { ...press, stack, repo });
