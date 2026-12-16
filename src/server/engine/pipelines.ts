import type { Pipeline, PipelineStage, PipelinesResponse } from "../../contract.js";
import type { DeployEnvironmentWire } from "../../deploysWire.js";
import { deployEnvironments, type EnvironmentsDeps } from "./environments.js";
import { commitsBehind, type Git, pipelineHead, repoFolder } from "./git.js";

// Use the very same current deploy and computer as /environments, including a previous success after a failed deploy.
const stageOf = ({ stack, device, deviceId, triggers, current }: DeployEnvironmentWire): PipelineStage => {
    const from = triggers.find((trigger) => trigger.after !== undefined)?.after?.stack;
    const via = triggers.some((trigger) => trigger.ci !== undefined) ? "ci"
        : from !== undefined ? "after"
        : triggers.some((trigger) => trigger.registry !== undefined) ? "registry"
        : "manual";
    return {
        stack,
        device,
        via,
        ...(deviceId === undefined ? {} : { deviceId }),
        ...(current === undefined ? {} : { commit: current.commit }),
        ...(from === undefined ? {} : { from }),
    };
};

const pipelineOf = async (root: string, repo: string, environments: DeployEnvironmentWire[], git?: Git): Promise<Pipeline> => {
    const dir = await repoFolder(root, repo).catch(() => undefined);
    const head = dir === undefined ? undefined : await pipelineHead(dir, git);
    const byName = new Map(environments.map(stageOf).map((stage) => [stage.stack, stage]));
    const stages: PipelineStage[] = [];
    const seen = new Set<string>();
    // Visit the predecessor first. Mark on entry since the manifest can still contain a cycle across several stacks.
    const visit = (stage: PipelineStage): void => {
        if (seen.has(stage.stack)) {
            return;
        }
        seen.add(stage.stack);
        const previous = stage.from === undefined ? undefined : byName.get(stage.from);
        if (previous !== undefined) {
            visit(previous);
        }
        stages.push(stage);
    };
    byName.forEach(visit);

    // Stages often run the same commit. Count each distinct range only once in this repository.
    const counts = new Map<string, number | undefined>();
    for (const stage of stages) {
        const before = stage.from === undefined ? head?.commit : byName.get(stage.from)?.commit;
        if (dir === undefined || stage.commit === undefined || before === undefined) {
            continue;
        }
        const range = `${stage.commit}..${before}`;
        if (!counts.has(range)) {
            counts.set(range, await commitsBehind(dir, stage.commit, before, git));
        }
        const behind = counts.get(range);
        if (behind !== undefined) {
            stage.behind = behind;
        }
    }
    return { repo, ...(head === undefined ? {} : { head }), stages };
};

export const deployPipelines = async (deps: EnvironmentsDeps): Promise<PipelinesResponse> => {
    const { environments } = await deployEnvironments(deps);
    const repos = Map.groupBy(environments, (environment) => environment.repo);
    const pipelines = await Promise.all([...repos].map(([repo, stacks]) => pipelineOf(deps.root, repo, stacks, deps.git)));
    return { pipelines };
};
