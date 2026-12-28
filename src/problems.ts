import type { InboxAgent } from "@intentic/extension-api";
import type { DeployAgent } from "./contract";
import type { DeployEnvironmentWire, DeployRecordWire, StackHealthWire } from "./deploysWire";
import { recordTime } from "./environments";

// WHAT A MANAGED ENVIRONMENT OWES THE INBOX: one row at most, its stack down before its last deploy gone wrong. Pure, so
// the rule is tested without a host. Everything else on the board (a raw stack, a Komodo's alerts) stays the tile's.

export interface EnvironmentProblem {
    readonly id: string;
    readonly environment: DeployEnvironmentWire;
    readonly title: string;
    // What went wrong, in one line, when the engine said.
    readonly why?: string | undefined;
    readonly severity: "danger" | "warning";
    readonly since?: number | undefined;
    readonly agent?: InboxAgent | undefined;
}

// How long a stack is down before it is told: a restart takes less, and so does a computer's reboot.
const DOWN_MS = 5 * 60_000;
const UNREACHABLE_MS = 15 * 60_000;

const DOWN: Partial<Record<StackHealthWire, { readonly words: string; readonly severity: EnvironmentProblem["severity"]; readonly after: number }>> = {
    unhealthy: { words: `is unhealthy`, severity: `danger`, after: DOWN_MS },
    restarting: { words: `keeps restarting`, severity: `danger`, after: DOWN_MS },
    missing: { words: `is not on its computer`, severity: `danger`, after: DOWN_MS },
    stopped: { words: `is stopped`, severity: `warning`, after: DOWN_MS },
    unreachable: { words: `can't be reached`, severity: `warning`, after: UNREACHABLE_MS },
};

const FAILED: Partial<Record<DeployRecordWire["outcome"], { readonly words: string; readonly severity: EnvironmentProblem["severity"] }>> = {
    failed: { words: `deploy failed`, severity: `danger` },
    "rolled-back": { words: `deploy rolled back`, severity: `warning` },
    refused: { words: `deploy refused`, severity: `warning` },
};

const firstLine = (text: string | undefined): string | undefined => text?.split(`\n`).find((line) => line.trim() !== ``)?.trim();

const agentOf = (agent: DeployAgent | undefined): InboxAgent | undefined =>
    agent === undefined ? undefined : { conversationId: agent.conversationId, stance: agent.stance, label: agent.label, hint: agent.hint };

const problemOf = (environment: DeployEnvironmentWire, now: number): Omit<EnvironmentProblem, "environment" | "agent"> | undefined => {
    const { repo, stack, state, stateSince, latest, active, ownedElsewhere } = environment;
    // Deploying now, or another sandbox's to look after.
    if (active !== undefined || ownedElsewhere) {
        return undefined;
    }
    const down = DOWN[state];
    const since = stateSince === undefined ? undefined : Date.parse(stateSince);
    // A computer that cannot be reached says nothing of a stack that never ran on it.
    if (down !== undefined && since !== undefined && now - since >= down.after && (environment.current !== undefined || latest !== undefined)) {
        return { id: `${repo}/${stack}@${since}`, title: `${stack} ${down.words}`, severity: down.severity, since };
    }
    const failed = latest === undefined ? undefined : FAILED[latest.outcome];
    return latest === undefined || failed === undefined
        ? undefined
        : { id: `${repo}/${stack}#${latest.id}`, title: `${stack} ${failed.words}`, why: firstLine(latest.error), severity: failed.severity, since: recordTime(latest) };
};

/** `agentFor` answers the agent last put on fixing an environment's stack, if any. */
export const environmentProblems = (
    environments: readonly DeployEnvironmentWire[],
    now: number,
    agentFor: (environment: DeployEnvironmentWire) => DeployAgent | undefined,
): EnvironmentProblem[] =>
    environments.flatMap((environment) => {
        const problem = problemOf(environment, now);
        return problem === undefined ? [] : [{ ...problem, environment, agent: agentOf(agentFor(environment)) }];
    });

/** Whether an agent is on it now, so that it is not the reader's move. */
export const beingFixed = ({ agent }: EnvironmentProblem): boolean => agent?.stance === `working` || agent?.stance === `waiting`;
