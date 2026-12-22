<!-- ONE STACK AS A ROW: its name, its services by name (what a stack is reads off "web, api, postgres" before anything
     else does, and the one that is down is the one in red), what it runs, and since when, each in a column of its own
     down the whole page. What is wrong is under it in full, with the reason it was given: said once, here. One press
     opens it. The columns give way as the pane narrows: services first, then what it runs. Together they stay under the
     33rem a 48rem row leaves beside its name (<Row> keeps 11rem for it), or the whole cluster drops to a second line. -->
<script setup lang="ts">
import { formatElapsed, formatTimestamp, Icon, Row, timeAgo, toneInk } from "@intentic/extension-ui";
import { computed } from "vue";
import type { DeployService } from "../contract";
import { shortCommit } from "../environments";
import { inTrouble, type Problem, serviceState, type StackPart, statusWords } from "../estate";
import { imageLabel } from "../stateVisual";
import { SERVICE_LOOK } from "./serviceLook";
import StackMark from "./StackMark.vue";

const { part, agent } = defineProps<{
    part: StackPart;
    /** An agent this board started is on it. */
    agent?: boolean;
}>();
const emit = defineEmits<{ press: [] }>();

// As many as fit the column by name, the ones in trouble first; the rest as a count, named on hover.
const NAMED = 4;
const services = computed<DeployService[]>(() => part.services.toSorted((a, b) => Number(inTrouble(b, part.state)) - Number(inTrouble(a, part.state))));
const named = computed(() => (services.value.length <= NAMED + 1 ? services.value : services.value.slice(0, NAMED)));
const others = computed(() => services.value.slice(named.value.length));
const lookOf = (service: DeployService) => SERVICE_LOOK[serviceState(service, part.state)];
const tip = (service: DeployService): string => `${service.name}: ${statusWords(service.status) ?? lookOf(service).word}`;

// What it runs: the commit Intentic deployed, else the one image of a stack that has one.
const image = computed(() => (part.services.length === 1 ? part.services[0]?.image : part.resource?.image));
const updateAvailable = computed(() => part.resource?.updateAvailable === true);

// An age in its largest unit ("8h", "19d"): rows are compared, and "1d 21h" beside "8h 34m" has to be worked out.
const HOUR = 3600;
const ageOf = (at: number): string => {
    const seconds = Math.max(0, (Date.now() - at) / 1000);
    const unit = seconds >= 24 * HOUR ? 24 * HOUR : seconds >= HOUR ? HOUR : 60;
    return formatElapsed(Math.floor(seconds / unit) * unit);
};
// Deployed by Intentic, so its age is the deploy's; on a phone the age alone says it.
const deployedAgo = computed(() => (part.deploying || part.commit === undefined || part.since === undefined ? undefined : `${ageOf(part.since)} ago`));
const since = computed(() => {
    if (part.deploying) {
        return `deploying`;
    }
    if (part.state === `running` && part.since !== undefined) {
        return `up ${ageOf(part.since)}`;
    }
    return part.state === `running` ? `up` : part.state;
});
const sinceTip = computed(() => {
    if (part.deploying) {
        return part.environment?.active === undefined ? undefined : shortCommit(part.environment.active.commit);
    }
    return part.since === undefined || part.state === `stopped` ? undefined : formatTimestamp(part.since);
});

const wordsOf = (problem: Problem): string => (problem.at === undefined ? problem.words : `${problem.words} ${timeAgo(problem.at, { days: true })}`);
</script>

<template>
    <Row as="button" indent :class="part.resting ? `opacity-70` : ``" @click="emit(`press`)">
        <template #lead="{ mark }"><StackMark :part="part" :mark="mark" /></template>
        <template #title>
            <span class="flex min-w-0 items-baseline gap-2">
                <span class="min-w-0 truncate text-content" v-tooltip.overflow="part.name">{{ part.name }}</span>
                <Icon v-if="agent" name="sparkles" class="shrink-0 text-2xs text-primary-500" v-tooltip.top="`An agent is on it`" aria-label="An agent is on it" />
                <span v-if="updateAvailable" class="shrink-0 text-2xs font-normal" :class="toneInk(`info`)">newer image</span>
            </span>
        </template>
        <template #meta>
            <span class="flex items-baseline gap-4">
                <span class="hidden w-72 items-baseline gap-x-3 overflow-hidden @3xl:flex">
                    <span v-for="service in named" :key="service.name" class="inline-flex min-w-0 items-center gap-1.5" v-tooltip.top="tip(service)">
                        <span class="size-1.5 shrink-0 rounded-full" :class="lookOf(service).dot" aria-hidden="true" />
                        <span class="truncate" :class="inTrouble(service, part.state) ? toneInk(`danger`) : `text-muted`">{{ service.name }}</span>
                    </span>
                    <span v-if="others.length > 0" class="shrink-0" v-tooltip.top="others.map(tip).join(`\n`)">+{{ others.length }}</span>
                </span>
                <span class="hidden w-20 truncate @md:block" v-tooltip.top="part.commit ?? image">
                    <span v-if="part.commit" class="font-mono">{{ shortCommit(part.commit) }}</span>
                    <template v-else-if="image">{{ imageLabel(image) }}</template>
                </span>
                <span class="shrink-0 text-right whitespace-nowrap @md:w-32" v-tooltip.top="sinceTip">
                    <template v-if="deployedAgo"><span class="hidden @md:inline">deployed </span>{{ deployedAgo }}</template>
                    <template v-else>{{ since }}</template>
                </span>
            </span>
        </template>
        <template v-if="part.problems.length > 0" #below>
            <span class="flex min-w-0 flex-col gap-0.5 text-2xs">
                <span v-for="problem in part.problems" :key="problem.words" class="flex min-w-0 flex-wrap items-baseline gap-x-2">
                    <span :class="toneInk(part.tone ?? `warning`)">{{ wordsOf(problem) }}</span>
                    <span v-if="problem.cause" class="min-w-0 truncate text-muted" v-tooltip.overflow="problem.cause">{{ problem.cause }}</span>
                </span>
            </span>
        </template>
    </Row>
</template>
