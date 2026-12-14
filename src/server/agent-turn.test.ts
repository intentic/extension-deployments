import type { ExtensionServerApi } from "@intentic/extension-api";
import { describe, expect, test } from "vitest";
import { startAgentTurn } from "./agent-turn.js";

// Who a board's turn is started as: whoever pressed, carrying the model they picked, or the extension itself, whose
// run the sandbox puts on the `deployment-fix` job's setup whatever it names.

interface Started {
    readonly as: string | undefined;
    readonly path: string;
    readonly body: Record<string, unknown>;
}

const fakeApi = (): { readonly api: ExtensionServerApi; readonly started: Started[] } => {
    const started: Started[] = [];
    const doors = (as: string | undefined) => ({
        json: async (path: string, init?: RequestInit): Promise<unknown> => {
            started.push({ as, path, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
            return {};
        },
    });
    // SAFETY: startAgentTurn reaches only `daemon.json` and `daemon.asCaller`, which this stands in for.
    const api = { daemon: { ...doors(undefined), asCaller: (caller: { assertion: string }) => doors(caller.assertion) } } as unknown as ExtensionServerApi;
    return { api, started };
};

const REQUEST = { kind: "deploy-fix", name: "shop", title: "Fix shop", prompt: "it is down", pick: { agent: "claude", model: "claude-opus-4-8" } };

describe("startAgentTurn", () => {
    test("a press starts the turn as whoever pressed, with their pick", async () => {
        const { api, started } = fakeApi();
        await startAgentTurn(api, { ...REQUEST, pressedBy: { kind: "person", assertion: "owner-pressed" } });
        expect(started).toEqual([
            {
                as: "owner-pressed",
                path: "/agent",
                body: expect.objectContaining({ runRole: "deployment-fix", unattended: true, isolated: true, agent: "claude", model: "claude-opus-4-8" }),
            },
        ]);
    });

    test("with nobody behind it, the extension starts it as itself", async () => {
        const { api, started } = fakeApi();
        await startAgentTurn(api, REQUEST);
        expect(started.map((start) => start.as)).toEqual([undefined]);
    });
});
