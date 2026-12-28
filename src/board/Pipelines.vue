<!-- ONE REPOSITORY'S STACKS, BY WHERE A COMMIT TRAVELS: from its HEAD through every stage it deploys to, a stage drawn after
     the one it follows. What moves a commit along sits on the arrow into each stage (CI, after another stack, newer
     images, by hand), with how far behind the stage is and the press that closes the gap: Promote from the stage before,
     or Deploy HEAD. A press that is held says why, there. A stage opens its stack. -->
<script setup lang="ts">
import { Await, Button, ConfirmDialog, Icon, sandboxFaceOf, timeAgo, toneInk } from "@intentic/extension-ui";
import { computed, ref } from "vue";
import type { Pipeline, PipelineStage } from "../contract";
import type { DeployEnvironmentWire } from "../deploysWire";
import { shortCommit } from "../environments";
import type { StackPart } from "../estate";
import { STATE_LOOK, stateInk } from "../stateVisual";
import { usePipelines } from "../useEstate";

const { repo, stacks, environments, busyOn } = defineProps<{
    repo: string;
    stacks: readonly StackPart[];
    environments: readonly DeployEnvironmentWire[];
    busyOn: (environment: DeployEnvironmentWire) => boolean;
}>();
const emit = defineEmits<{
    open: [part: StackPart];
    deploy: [environment: DeployEnvironmentWire];
    promote: [environment: DeployEnvironmentWire, to: string];
}>();

const pipelines = usePipelines(() => true);
const ofRepo = (all: readonly Pipeline[]): Pipeline[] => all.filter((pipeline) => pipeline.repo === repo);

const environmentOf = (repo: string, stack: string): DeployEnvironmentWire | undefined =>
    environments.find((environment) => environment.repo === repo && environment.stack === stack);
const partOf = (repo: string, stack: string): StackPart | undefined => stacks.find((part) => part.environment?.repo === repo && part.environment.stack === stack);

/** The stages in columns: a stage one column after the one it follows (HEAD is column 0). */
const columns = (pipeline: Pipeline): PipelineStage[][] => {
    const depth = new Map<string, number>();
    const depthOf = (stage: PipelineStage, seen: Set<string> = new Set()): number => {
        const known = depth.get(stage.stack);
        if (known !== undefined) {
            return known;
        }
        const before = stage.from === undefined || seen.has(stage.stack) ? undefined : pipeline.stages.find((other) => other.stack === stage.from);
        const value = before === undefined ? 1 : depthOf(before, new Set([...seen, stage.stack])) + 1;
        depth.set(stage.stack, value);
        return value;
    };
    const out: PipelineStage[][] = [];
    for (const stage of pipeline.stages) {
        const at = depthOf(stage) - 1;
        out[at] = [...(out[at] ?? []), stage];
    }
    return out.filter((column) => column !== undefined);
};

const VIA: Record<PipelineStage[`via`], string> = { ci: `CI deploys`, after: `deploys after it`, registry: `newer images`, manual: `by hand` };

/** What the arrow into a stage offers: the press that closes its gap, or why that press is held. */
interface Gap {
    readonly label: string;
    readonly held: string | undefined;
    readonly run: (() => void) | undefined;
}
const gapOf = (pipeline: Pipeline, stage: PipelineStage): Gap | undefined => {
    const target = environmentOf(pipeline.repo, stage.stack);
    if (target === undefined || stage.behind === undefined || stage.behind === 0) {
        return undefined;
    }
    const heldOnTarget =
        target.ownedElsewhere
            ? `owned by ${sandboxFaceOf(target.ownedBy)?.name ?? `another sandbox`}`
            : target.ungranted.length > 0
              ? `${target.ungranted.length} ${target.ungranted.length === 1 ? `secret` : `secrets`} not granted`
              : undefined;
    if (stage.from === undefined) {
        return { label: `Deploy HEAD`, held: heldOnTarget, run: () => emit(`deploy`, target) };
    }
    const source = environmentOf(pipeline.repo, stage.from);
    const sourcePart = partOf(pipeline.repo, stage.from);
    const held =
        heldOnTarget ??
        (source?.current === undefined
            ? `${stage.from} has not deployed yet`
            : sourcePart?.state === `unhealthy`
              ? `${stage.from} is unhealthy`
              : sourcePart?.deploying === true
                ? `${stage.from} is deploying`
                : undefined);
    return { label: `Promote`, held, run: source === undefined ? undefined : () => (asking.value = { from: source, to: stage.stack }) };
};

// Promotion changes what a later stage (often production) runs: asked first.
const asking = ref<{ from: DeployEnvironmentWire; to: string } | undefined>(undefined);
const question = computed(() => {
    const next = asking.value;
    if (next === undefined) {
        return undefined;
    }
    const commit = next.from.current === undefined ? `its commit` : shortCommit(next.from.current.commit);
    return { header: `Promote ${next.from.stack} to ${next.to}?`, description: `${next.to} is deployed at what ${next.from.stack} runs now, ${commit}, with the same images by digest.` };
});
const confirm = (): void => {
    const next = asking.value;
    asking.value = undefined;
    if (next !== undefined) {
        emit(`promote`, next.from, next.to);
    }
};
const stageLook = (pipeline: Pipeline, stage: PipelineStage) => {
    const part = partOf(pipeline.repo, stage.stack);
    return { part, look: part === undefined ? undefined : STATE_LOOK[part.state] };
};
</script>

<template>
    <Await :of="pipelines" label="Reading where commits travel">
        <template #default="{ data }">
            <p v-if="ofRepo(data.pipelines).length === 0" class="py-6 text-sm text-muted">
                {{ repo }} declares no stacks. Its <span class="font-mono">.intentic/stacks.json</span> names where it deploys; its line of stages draws here.
            </p>
            <div class="flex min-w-0 flex-col gap-6">
                <section v-for="pipeline in ofRepo(data.pipelines)" :key="pipeline.repo" class="flex min-w-0 flex-col gap-2" :aria-label="pipeline.repo">
                    <h2 class="text-sm font-medium text-content">{{ pipeline.repo }}</h2>
                    <div class="flex min-w-0 items-start gap-0 overflow-x-auto pb-1">
                        <!-- HEAD: what a deploy from the repository would carry. -->
                        <div class="ui-card flex w-44 shrink-0 flex-col gap-1">
                            <span class="text-xs font-medium text-content">HEAD</span>
                            <span v-if="pipeline.head" class="font-mono text-xs text-content">{{ shortCommit(pipeline.head.commit) }}</span>
                            <span v-if="pipeline.head?.subject" class="line-clamp-2 text-2xs text-muted">{{ pipeline.head.subject }}</span>
                            <span v-if="pipeline.head?.at" class="text-2xs text-subtle">{{ timeAgo(pipeline.head.at, { days: true }) }}</span>
                        </div>
                        <div v-for="(column, index) in columns(pipeline)" :key="index" class="flex shrink-0 flex-col gap-2">
                            <div v-for="stage in column" :key="stage.stack" class="flex items-stretch">
                                <!-- The arrow in: how a commit gets here, how far behind it is, and the press that closes it. -->
                                <div class="flex w-28 shrink-0 flex-col items-center justify-center gap-1 px-2 text-center text-2xs text-subtle">
                                    <!-- The stage it follows is the one the arrow leaves, unless several stand there. -->
                                    <span v-if="stage.via === `after` && (columns(pipeline)[index - 1]?.length ?? 0) > 1" class="line-clamp-2 w-full break-words" v-tooltip.overflow="stage.from">
                                        after {{ stage.from }}
                                    </span>
                                    <span v-else>{{ VIA[stage.via] }}</span>
                                    <span class="relative block h-px w-full bg-line-strong" aria-hidden="true">
                                        <Icon name="chevron-right" class="absolute -right-1.5 -top-1.5 text-xs text-line-strong" />
                                    </span>
                                    <template v-for="gap in [gapOf(pipeline, stage)]" :key="`gap`">
                                        <span v-if="stage.behind !== undefined && stage.behind > 0" :class="toneInk(`info`)">
                                            {{ stage.behind }} {{ stage.behind === 1 ? `commit` : `commits` }} behind
                                        </span>
                                        <span v-else-if="stage.behind === 0">up to date</span>
                                        <Button
                                            v-if="gap"
                                            :label="gap.label"
                                            size="small"
                                            tier="boring"
                                            :disabled="gap.held !== undefined || gap.run === undefined || (environmentOf(pipeline.repo, stage.stack) !== undefined && busyOn(environmentOf(pipeline.repo, stage.stack)!))"
                                            @click="gap.run?.()"
                                        />
                                        <span v-if="gap?.held" :class="toneInk(`warning`)">held: {{ gap.held }}</span>
                                    </template>
                                </div>
                                <!-- The stage, as its row on the list says it. -->
                                <template v-for="seen in [stageLook(pipeline, stage)]" :key="`stage`">
                                    <button
                                        type="button"
                                        class="ui-card flex w-56 shrink-0 flex-col gap-1 text-left transition-colors hover:bg-content/5"
                                        :class="seen.part?.tone === `danger` ? `bg-danger/5` : seen.part?.tone === `warning` ? `bg-warning/5` : ``"
                                        :disabled="seen.part === undefined"
                                        @click="seen.part && emit(`open`, seen.part)"
                                    >
                                        <span class="truncate text-sm font-medium text-content">{{ stage.stack }}</span>
                                        <span class="truncate text-2xs text-subtle">{{ stage.deviceId ?? stage.device }}</span>
                                        <span v-if="stage.commit" class="font-mono text-xs text-content">{{ shortCommit(stage.commit) }}</span>
                                        <span v-else class="text-xs text-muted">not deployed yet</span>
                                        <span v-if="seen.part && seen.part.problems.length > 0" class="truncate text-2xs" :class="toneInk(seen.part.tone ?? `warning`)" v-tooltip.overflow="seen.part.problems[0]?.words">
                                            {{ seen.part.problems[0]?.words }}
                                        </span>
                                        <span v-else-if="seen.look && seen.part" class="inline-flex items-center gap-1 text-2xs" :class="stateInk(seen.part.state)">
                                            <Icon :name="seen.look.icon" :spin="seen.look.spin" />
                                            {{ seen.look.label }}
                                        </span>
                                    </button>
                                </template>
                            </div>
                        </div>
                    </div>
                </section>
            </div>
            <ConfirmDialog
                :open="question !== undefined"
                :header="question?.header ?? ``"
                :description="question?.description"
                confirm-label="Promote"
                confirm-icon="arrow-up-right"
                @cancel="asking = undefined"
                @confirm="confirm"
            />
        </template>
    </Await>
</template>
