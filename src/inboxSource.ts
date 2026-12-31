import type { InboxFinding, InboxFixPress, InboxSource } from "@intentic/extension-api";
import { sandboxPoll } from "@intentic/extension-api";
import { runPickOf } from "@intentic/sandbox-contract/schemas/agent";
import { agentIdOf } from "./agentIds";
import { deployBoards } from "./attention";
import { type AgentPress, type DeployAgent, deviceConnection, FIX_JOB } from "./contract";
import type { DeployEnvironmentWire } from "./deploysWire";
import { host } from "./host";
import { startFix } from "./launchAgent";
import { beingFixed, type EnvironmentProblem, environmentProblems } from "./problems";
import { environmentsQuery } from "./useEnvironments";

// THE BOARD'S PROBLEMS IN THE INBOX (host 2.103.0), beside what the sandbox's checks and feeds find: a managed stack that
// is down, or whose last deploy went wrong. The view keeps its own tile (`ownTile`), being where deploys are made.

// The published types may predate the facet and the flag, which a host from before them must not be handed either.
type OperationsSource = InboxSource & { readonly ownTile: true };
const OPERATIONS = `operations` as InboxFinding["facet"];
// Host 2.109.0 on; an older one ignores it.
type StartingFinding = InboxFinding & { readonly startsAs?: string | undefined };

/** Whether the host's Inbox takes these: 2.103.0 on. */
export const takesOperations = (apiVersion: string): boolean => {
    const [major = 0, minor = 0] = apiVersion.split(`.`).map(Number);
    return major > 2 || (major === 2 && minor >= 103);
};

const { state: environments, start: startEnvironmentsPoll } = sandboxPoll<readonly DeployEnvironmentWire[]>({
    host,
    everyMs: 60_000,
    initial: () => [],
    read: async (api) => (await api.sandbox.fetch({ ...environmentsQuery(), staleTime: 15_000 })).environments,
});
export { startEnvironmentsPoll };

const connectionOf = (environment: DeployEnvironmentWire): string | undefined => (environment.deviceId === undefined ? undefined : deviceConnection(environment.deviceId));

const agentFor = (environment: DeployEnvironmentWire): DeployAgent | undefined => {
    const connection = connectionOf(environment);
    return connection === undefined ? undefined : deployBoards().get(connection)?.agents.find((agent) => agent.kind === `fix` && agent.stack === environment.stack);
};

const current = (): EnvironmentProblem[] => environmentProblems(environments.value, Date.now(), agentFor);

export const findingOf = (problem: EnvironmentProblem): StartingFinding => {
    const { agent, environment } = problem;
    const connection = connectionOf(environment);
    const free = connection !== undefined && (agent === undefined || agent.stance === `ended` || agent.stance === `landed`);
    return {
        id: problem.id,
        facet: OPERATIONS,
        title: problem.title,
        where: environment.device,
        move: beingFixed(problem) ? `agent` : `you`,
        owes: problem.why,
        severity: problem.severity,
        since: problem.since,
        agent,
        // By this the host takes the row off the reader as its agent starts, whenever the board is next read.
        startsAs: connection === undefined || agent !== undefined ? undefined : agentIdOf(connection, environment.stack, `fix`),
        fix: free
            ? {
                  label: `Fix with agent`,
                  role: FIX_JOB,
                  attempt: agent === undefined ? undefined : { summary: agent.label, continuable: agent.stance === `ended` },
                  loud: problem.severity === `danger`,
              }
            : undefined,
    };
};

const pressOf = ({ pick, resume, booking }: InboxFixPress): AgentPress => {
    const standing = host().models.agentRun(FIX_JOB);
    const named = pick ?? (booking !== undefined && standing.model !== `` ? standing : undefined);
    return { ...(named === undefined ? {} : { pick: runPickOf(named) }), mode: resume, ...booking };
};

export const deploymentsSource = (): OperationsSource => ({
    view: `deployments`,
    ownTile: true,
    findings: () => current().map(findingOf),
    open: (id) => {
        const problem = current().find((each) => each.id === id);
        const connection = problem === undefined ? undefined : connectionOf(problem.environment);
        const api = host();
        api.navigate(api.links.extension(`deployments`, undefined, connection === undefined ? undefined : { query: { connection } }));
    },
    fix: async (id, press) => {
        const problem = current().find((each) => each.id === id);
        const connection = problem === undefined ? undefined : connectionOf(problem.environment);
        if (problem === undefined || connection === undefined) {
            throw new Error(`That problem is over.`);
        }
        const { stack } = problem.environment;
        await startFix(connection, { resource: { kind: `stack`, id: stack, name: stack }, press: pressOf(press) });
    },
    warm: () => [environmentsQuery()],
});
