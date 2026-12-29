<!-- ONE REPOSITORY'S STACKS, BY WHERE A COMMIT TRAVELS, top to bottom: its newest commit, then every stage it deploys to, a
     stage under the one it follows and joined to it. A stage says what is wrong with it or else what brings a commit there
     (CI, after another stack, newer images, by hand), how far behind it is, and has the press that closes the gap: Promote
     from the stage before, or Deploy latest. A press that is held says why, there. A stage opens its stack. The stages stood
     side by side until 2026-12-29, each as wide as a card: production, the last of them, was off the page's edge at the
     width most people have, and a commit's hash was the largest thing on each. -->
<script setup lang="ts">
import { Await, BrandMark, Button, ConfirmDialog, Icon, Row, RowGroup, sandboxFaceOf, StatusBadge, timeAgo, toneInk, useNow } from "@intentic/extension-ui";
import { computed, ref } from "vue";
import type { Pipeline, PipelineStage } from "../contract";
import type { DeployEnvironmentWire } from "../deploysWire";
import { shortCommit } from "../environments";
import type { StackPart } from "../estate";
import { sinceOf } from "../stackWords";
import { usePipelines } from "../useEstate";
import SinceLine from "./SinceLine.vue";
import StackFace from "./StackFace.vue";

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

/** The stages in the order a commit reaches them: each right under the one it follows, with its own followers under it. */
const inOrder = (pipeline: Pipeline): PipelineStage[] => {
    const known = new Set(pipeline.stages.map((stage) => stage.stack));
    const out: PipelineStage[] = [];
    const walk = (from: string | undefined): void => {
        for (const stage of pipeline.stages) {
            const before = stage.from !== undefined && known.has(stage.from) ? stage.from : undefined;
            if (before === from && !out.includes(stage)) {
                out.push(stage);
                walk(stage.stack);
            }
        }
    };
    walk(undefined);
    // Two stages naming each other follow nothing: they are still stages.
    return [...out, ...pipeline.stages.filter((stage) => !out.includes(stage))];
};

const VIA: Record<PipelineStage[`via`], string> = { ci: `CI deploys it`, after: `Follows`, registry: `Follows newer images`, manual: `Deployed by hand` };
const viaOf = (stage: PipelineStage): string => (stage.via === `after` && stage.from !== undefined ? `${VIA.after} ${stage.from}` : VIA[stage.via]);

/** What closes the gap before a stage: the press that closes its gap, or why that press is held. */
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
        return { label: `Deploy latest`, held: heldOnTarget, run: () => emit(`deploy`, target) };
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

const now = useNow(true, 60_000);
/** Everything a stage's row says, worked out once. */
const stageRow = (pipeline: Pipeline, stage: PipelineStage) => {
    const part = partOf(pipeline.repo, stage.stack);
    const environment = environmentOf(pipeline.repo, stage.stack);
    const gap = gapOf(pipeline, stage);
    const problem = part?.problems[0]?.words;
    return {
        part,
        gap,
        problem,
        // What holds the press is often what is already wrong with the stage, said right above it.
        held: gap?.held === problem ? undefined : gap?.held,
        since: part === undefined ? undefined : sinceOf(part, now.value),
        busy: environment !== undefined && busyOn(environment),
    };
};
/** Whether any stage has a press. */
const pressed = (pipeline: Pipeline): boolean => pipeline.stages.some((stage) => gapOf(pipeline, stage) !== undefined);
// Where rows are one height: on a phone a stage's press takes a line of its own, and the join would stop halfway.
const LINE = `absolute left-1/2 hidden h-4 w-px bg-line-strong @md:block`;
</script>

<template>
    <Await :of="pipelines" label="Reading where commits travel">
        <template #default="{ data }">
            <p v-if="ofRepo(data.pipelines).length === 0" class="py-6 text-sm text-muted">
                {{ repo }} declares no stacks. Its <span class="font-mono">.intentic/stacks.json</span> names where it deploys; its line of stages draws here.
            </p>
            <div class="flex min-w-0 flex-col gap-6">
                <RowGroup v-for="pipeline in ofRepo(data.pipelines)" :key="pipeline.repo" class="@container min-w-0" :aria-label="pipeline.repo">
                    <template #label>
                        <span class="inline-flex min-w-0 items-center gap-2"><Icon name="pipelines" class="shrink-0 text-sm text-muted" /><span class="truncate">{{ pipeline.repo }}</span></span>
                    </template>
                    <!-- What a deploy from the repository would carry. -->
                    <Row lead="face">
                        <template #lead="{ mark }">
                            <span class="relative inline-flex shrink-0">
                                <BrandMark :size="mark" :name="pipeline.repo" icon="git-branch" />
                                <span v-if="pipeline.stages.length > 0" :class="LINE" class="top-full" aria-hidden="true" />
                            </span>
                        </template>
                        <template #title><span class="block truncate" v-tooltip.overflow="pipeline.head?.subject">{{ pipeline.head?.subject ?? `Nothing committed yet` }}</span></template>
                        <template #description><span class="text-subtle">Newest commit</span></template>
                        <template v-if="pipeline.head?.at" #meta>
                            <span class="inline-flex items-center gap-1.5 whitespace-nowrap text-muted" v-tooltip.top="{ title: `Commit`, rows: [{ label: `Hash`, value: shortCommit(pipeline.head.commit) }] }">
                                <Icon name="clock" class="shrink-0 text-xs text-subtle" aria-hidden="true" />{{ timeAgo(pipeline.head.at, { days: true }) }}
                            </span>
                        </template>
                    </Row>
                    <template v-for="(stage, index) in inOrder(pipeline)" :key="stage.stack">
                        <template v-for="row in [stageRow(pipeline, stage)]" :key="`row`">
                            <Row lead="face" controls="under" :interactive="row.part !== undefined" :class="row.part ? `cursor-pointer` : ``" @click="row.part && emit(`open`, row.part)">
                                <template #lead="{ mark }">
                                    <span class="relative inline-flex shrink-0">
                                        <span :class="LINE" class="bottom-full" aria-hidden="true" />
                                        <StackFace v-if="row.part" :part="row.part" :size="mark" />
                                        <BrandMark v-else :size="mark" :name="stage.stack" icon="boxes" idle />
                                        <span v-if="index < pipeline.stages.length - 1" :class="LINE" class="top-full" aria-hidden="true" />
                                    </span>
                                </template>
                                <template #title>
                                    <button v-if="row.part" type="button" class="block max-w-full truncate text-left hover:underline" v-tooltip.overflow="stage.stack" @click.stop="emit(`open`, row.part)">{{ stage.stack }}</button>
                                    <span v-else class="block truncate">{{ stage.stack }}</span>
                                </template>
                                <template #description>
                                    <span class="block truncate" :class="row.problem ? toneInk(row.part?.tone ?? `warning`) : `text-subtle`" v-tooltip.overflow="row.problem ?? viaOf(stage)">{{ row.problem ?? viaOf(stage) }}</span>
                                </template>
                                <template #meta>
                                    <span class="flex items-center gap-3">
                                        <span v-if="!stage.commit" class="text-muted">Not deployed yet</span>
                                        <StatusBadge v-else-if="stage.behind !== undefined && stage.behind > 0" variant="info" size="xs" icon="arrow-circle-up" :label="`${stage.behind} behind`" />
                                        <StatusBadge v-else-if="stage.behind === 0" variant="success" size="xs" icon="check" label="Newest" />
                                        <span v-if="row.since && stage.commit" class="hidden w-20 @md:flex"><SinceLine :since="row.since" /></span>
                                    </span>
                                </template>
                                <!-- One width for every stage's press, so that what stands before them is a column. -->
                                <template v-if="pressed(pipeline)" #control>
                                    <span class="flex w-28 @md:justify-end">
                                        <Button v-if="row.gap" :label="row.gap.label" size="small" tier="boring" :disabled="row.gap.held !== undefined || row.gap.run === undefined || row.busy" @click="row.gap.run?.()" />
                                    </span>
                                </template>
                                <template v-if="row.held" #below>
                                    <p class="text-right text-2xs" :class="toneInk(`warning`)">{{ row.gap?.label }} waits: {{ row.held }}</p>
                                </template>
                            </Row>
                        </template>
                    </template>
                </RowGroup>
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
