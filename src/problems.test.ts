import { expect, it } from "vitest";
import type { DeployAgent } from "./contract";
import { DeployEnvironmentWireSchema, type DeployEnvironmentWire } from "./deploysWire";
import { beingFixed, environmentProblems } from "./problems";

/* What reaches the Inbox of an environment, and what does not. */

const NOW = Date.parse(`2026-12-28T12:00:00Z`);
const ago = (minutes: number): string => new Date(NOW - minutes * 60_000).toISOString();
const record = (outcome: string, rest: object = {}) => ({ id: `dep-1`, repo: `infra`, stack: `web`, device: `z440`, commit: `abc1234`, trigger: { kind: `ci` }, outcome, queuedAt: ago(30), endedAt: ago(20), ...rest });
const environment = (rest: object): DeployEnvironmentWire => DeployEnvironmentWireSchema.parse({ repo: `infra`, stack: `web`, device: `z440`, deviceId: `z440`, state: `running`, stateSince: ago(600), current: record(`succeeded`), ...rest });
const none = () => undefined;
const titles = (rest: object): string[] => environmentProblems([environment(rest)], NOW, none).map((problem) => problem.title);

it(`tells a deploy that went wrong until a later one goes right, with the engine's first line`, () => {
    expect(environmentProblems([environment({ latest: record(`failed`, { error: `\npull access denied\nmore` }) })], NOW, none)).toMatchObject([
        { id: `infra/web#dep-1`, title: `web deploy failed`, why: `pull access denied`, severity: `danger`, since: NOW - 20 * 60_000 },
    ]);
    expect(titles({ latest: record(`rolled-back`) })).toEqual([`web deploy rolled back`]);
    expect(titles({ latest: record(`succeeded`) })).toEqual([]);
    expect(titles({ latest: record(`superseded`) })).toEqual([]);
});

it(`tells a stack that stays down, once, ahead of its last deploy`, () => {
    expect(titles({ state: `unhealthy`, stateSince: ago(6), latest: record(`failed`) })).toEqual([`web is unhealthy`]);
    expect(titles({ state: `restarting`, stateSince: ago(2) })).toEqual([]);
    expect(titles({ state: `unreachable`, stateSince: ago(10) })).toEqual([]);
    expect(titles({ state: `unreachable`, stateSince: ago(20) })).toEqual([`web can't be reached`]);
});

it(`says nothing of a stack deploying now, one another sandbox runs, or one never deployed`, () => {
    const down = { state: `missing`, stateSince: ago(60) };
    expect(titles({ ...down, active: record(`running`) })).toEqual([]);
    expect(titles({ ...down, ownedElsewhere: true })).toEqual([]);
    expect(titles({ ...down, current: undefined })).toEqual([]);
});

it(`carries the agent on the stack, and is not the reader's while it works`, () => {
    const agent: DeployAgent = { stack: `web`, conversationId: `deploy-fix-web`, kind: `fix`, startedAt: 1, stance: `working`, ongoing: true, label: `Fixing`, hint: `` };
    const [problem] = environmentProblems([environment({ latest: record(`failed`) })], NOW, () => agent);
    expect(problem?.agent).toEqual({ conversationId: `deploy-fix-web`, stance: `working`, label: `Fixing`, hint: `` });
    expect(beingFixed(problem!)).toBe(true);
});
