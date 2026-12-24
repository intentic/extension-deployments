import type { ProblemDesk } from "@intentic/extension-api";
import type { AgentSummary } from "@intentic/sandbox-contract/schemas/agents";
import { describe, expect, test } from "vitest";
import { type AgentAsk, boardAgents } from "./board-agents.js";

// Who a board's agent is started as, that one stack keeps one agent, and how the board reads how it stands: off the
// sandbox's roster, so an agent that failed stops being "on it" the moment it does.

type Asked = Parameters<ProblemDesk["start"]>;
type Answer = Awaited<ReturnType<ProblemDesk["start"]>>;

// SAFETY: the fields a stance is read off; the daemon's roster carries the rest.
const agentRow = (id: string, over: Partial<AgentSummary>): AgentSummary => ({ id, status: "idle", updatedAt: 1, attention: {}, ...over }) as AgentSummary;

const setup = (answer: Answer = { kind: "started", conversationId: "c1", attempt: 1 }) => {
    const asked: Asked[] = [];
    const roster: AgentSummary[] = [];
    const logged: string[] = [];
    let down = false;
    const agents = boardAgents(
        {
            start: async (...ask) => {
                asked.push(ask);
                return answer;
            },
        },
        {
            roster: async () => {
                if (down) {
                    throw new Error("the sandbox did not answer");
                }
                return roster;
            },
            log: (message) => logged.push(message),
        },
    );
    return { agents, asked, roster, logged, takeDown: () => (down = true) };
};

const ASK: AgentAsk = { connection: "device:rog", stack: "shop", kind: "fix", title: "Fix shop on rog", prompt: "it is down", nudge: "still down" };

describe("putting an agent on a stack", () => {
    test("a press is started as whoever pressed, with their pick, verb and booking", async () => {
        const { agents, asked } = setup();
        // SAFETY: a caller is passed on as it came; nothing here reads it.
        const pressedBy = { kind: "person", assertion: "owner-pressed" } as unknown as AgentAsk["pressedBy"];
        const press = { pick: { agent: "claude", model: "claude-opus-4-8" }, mode: "start-over", sendAt: 5, sendAtReopen: true } as const;
        expect(await agents.start({ ...ASK, pressedBy, press })).toEqual({ conversationId: "c1" });
        expect(asked).toEqual([[{ id: expect.stringMatching(/^deploy-fix-shop-/), title: "Fix shop on rog", brief: "it is down", nudge: "still down" }, { ...press, as: pressedBy }]]);
    });

    test("one stack is one problem per kind, and the same name on another computer is another", async () => {
        const { agents, asked } = setup();
        await agents.start(ASK);
        await agents.start({ ...ASK, prompt: "it is down again" });
        await agents.start({ ...ASK, kind: "environment" });
        await agents.start({ ...ASK, connection: "device:z440" });
        const [first, again, environment, elsewhere] = asked.map(([problem]) => problem.id);
        expect(again).toBe(first);
        expect(new Set([first, environment, elsewhere]).size).toBe(3);
    });

    test("a stack somebody is already on opens that agent, and a refusal says why", async () => {
        const busy = setup({ kind: "busy", conversationId: "working-on-it", reason: "Agent working" });
        expect(await busy.agents.start(ASK)).toEqual({ conversationId: "working-on-it" });
        const refused = setup({ kind: "refused", reason: "No model with allowance left" });
        await expect(refused.agents.start(ASK)).rejects.toMatchObject({ code: "CONFLICT", message: "No model with allowance left" });
    });
});

describe("who is on a board's stacks", () => {
    test("the latest attempt of each kind, as the roster has it now", async () => {
        const { agents, asked, roster } = setup();
        await agents.start(ASK);
        await agents.start({ ...ASK, kind: "environment" });
        const [fix, environment] = asked.map(([problem]) => problem.id);
        roster.push(
            agentRow(`${fix}`, { status: "error", startedAt: 10 }),
            agentRow(`${fix}_2`, { status: "running", startedAt: 20 }),
            agentRow(`${environment}`, { status: "error", startedAt: 5 }),
            agentRow("somebody-elses", { status: "running" }),
        );
        expect(await agents.on("device:rog", ["shop", "shop", "web"])).toEqual([
            { stack: "shop", kind: "fix", conversationId: `${fix}_2`, startedAt: 20, stance: "working", ongoing: true, label: expect.any(String), hint: expect.any(String) },
            { stack: "shop", kind: "environment", conversationId: `${environment}`, startedAt: 5, stance: "ended", ongoing: false, label: expect.any(String), hint: expect.any(String) },
        ]);
        expect(await agents.on("device:z440", ["shop"])).toEqual([]);
    });

    test("a roster that cannot be read costs the board its agents, not its stacks", async () => {
        const { agents, logged, takeDown } = setup();
        takeDown();
        expect(await agents.on("device:rog", ["shop"])).toEqual([]);
        expect(logged).toEqual(["could not read who is on device:rog's stacks: the sandbox did not answer"]);
    });
});
