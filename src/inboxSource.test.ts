import { expect, it } from "vitest";
import { agentIdOf } from "./agentIds";
import { DeployEnvironmentWireSchema } from "./deploysWire";
import { findingOf } from "./inboxSource";
import type { EnvironmentProblem } from "./problems";

/* The Inbox's row of a failed deploy, and the conversation it names for the agent a press would start. */

const problem = (over: Partial<EnvironmentProblem> = {}, environment: object = {}): EnvironmentProblem => ({
    id: `infra/web#dep-1`,
    environment: DeployEnvironmentWireSchema.parse({ repo: `infra`, stack: `web`, device: `z440`, deviceId: `z440`, state: `running`, ...environment }),
    title: `web deploy failed`,
    severity: `danger`,
    ...over,
});

it(`names the conversation the backend starts an agent in, while nobody is on it`, () => {
    expect(findingOf(problem())).toMatchObject({ move: `you`, startsAs: agentIdOf(`device:z440`, `web`, `fix`), fix: { label: `Fix with agent` } });
    const agent = { conversationId: `deploy-fix-web`, stance: `working`, label: `Agent working` } as const;
    expect(findingOf(problem({ agent }))).toMatchObject({ move: `agent`, startsAs: undefined, fix: undefined });
    // No computer of that name is paired, so no press can start one.
    expect(findingOf(problem({}, { deviceId: undefined }))).toMatchObject({ move: `you`, startsAs: undefined, fix: undefined });
});
