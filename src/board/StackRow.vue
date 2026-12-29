<!-- ONE STACK AS A ROW: its name and, under it, what is wrong with it and what it runs (what a stack is reads off "web, api,
     postgres" before anything else does), then which commit and since when at the row's end. The eye stays in one place:
     until 2026-12-25 the services and the image stood in columns of their own across the page, cut short where there was
     room and gone where there was not, each service behind a second green dot. What is wrong leads, in full, with the
     reason it was given: said once, here. What the badge that led here counted is marked on it: a breakage "New", a newer
     image in its own words. One press opens the stack. -->
<script setup lang="ts">
import { formatElapsed, formatTimestamp, Icon, Row, StatusBadge, timeAgo, toneInk } from "@intentic/extension-ui";
import { computed } from "vue";
import type { DeployService } from "../contract";
import { shortCommit } from "../environments";
import { brokeSince, inTrouble, type Problem, type StackPart, updatable } from "../estate";
import { imageLabel } from "../stateVisual";
import { stackMark } from "./marks";
import StateMark from "./StateMark.vue";

const { part, agent } = defineProps<{
    part: StackPart;
    /** An agent this board started is on it. */
    agent?: boolean;
}>();
const emit = defineEmits<{ press: [] }>();

// Its services, the ones in trouble first: the row cuts a long list short, and those are the ones to read.
const services = computed<DeployService[]>(() => part.services.toSorted((a, b) => Number(inTrouble(b, part.state)) - Number(inTrouble(a, part.state))));
// One service is what it runs, by its image; named too where neither the image nor the stack says it already ("wp-valkey").
const only = computed(() => (services.value.length === 1 ? services.value[0] : undefined));
const image = computed(() => {
    const full = only.value?.image ?? part.resource?.image;
    return full === undefined || full === `` ? undefined : imageLabel(full);
});
const named = computed(() => (only.value !== undefined && (only.value.name === part.name || image.value?.startsWith(only.value.name) === true) ? [] : services.value));
const broke = computed(() => brokeSince(part));
const newImage = computed(() => part.news.some((incident) => incident.tone === `info`));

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
    <Row as="button" :class="part.resting ? `opacity-70` : ``" @click="emit(`press`)">
        <template #lead="{ mark }"><StateMark :look="stackMark(part)" :mark="mark" :owner="part.owner" /></template>
        <template #title>
            <span class="flex min-w-0 items-baseline gap-2">
                <span class="min-w-0 truncate text-content" v-tooltip.overflow="part.name">{{ part.name }}</span>
                <Icon v-if="agent" name="sparkles" class="shrink-0 text-2xs text-primary-500" v-tooltip.top="`An agent is on it`" aria-label="An agent is on it" />
                <StatusBadge v-if="broke" class="shrink-0" :variant="part.tone ?? `warning`" loud size="xs" label="New" />
                <!-- Not seen yet, it wears the ink of the chip that counted it. -->
                <StatusBadge v-if="updatable(part)" class="shrink-0" :variant="newImage && !broke ? `primary` : `info`" :loud="newImage && !broke" size="xs" label="Newer image" />
            </span>
        </template>
        <template v-if="part.problems.length > 0 || named.length > 0 || image" #description>
            <span class="flex min-w-0 flex-col gap-0.5">
                <span v-for="problem in part.problems" :key="problem.words" class="flex min-w-0 flex-wrap items-baseline gap-x-2">
                    <span :class="toneInk(part.tone ?? `warning`)">{{ wordsOf(problem) }}</span>
                    <span v-if="problem.cause" class="min-w-0 truncate" v-tooltip.overflow="problem.cause">{{ problem.cause }}</span>
                </span>
                <span v-if="named.length > 0 || image" class="block truncate" v-tooltip.overflow="[...named.map((service) => service.name), ...(image ? [image] : [])].join(`, `)">
                    <template v-for="(service, index) in named" :key="service.name"
                        ><span :class="inTrouble(service, part.state) ? toneInk(`danger`) : ``">{{ service.name }}</span
                        >{{ index < named.length - 1 ? `, ` : `` }}</template
                    >
                    <span v-if="image" class="text-subtle" :class="named.length > 0 ? `ml-2` : ``">{{ image }}</span>
                </span>
            </span>
        </template>
        <template #meta>
            <span class="flex items-baseline gap-4">
                <span v-if="part.commit" class="hidden font-mono @md:block" v-tooltip.top="part.commit">{{ shortCommit(part.commit) }}</span>
                <span class="text-right whitespace-nowrap text-muted @md:w-32" v-tooltip.top="sinceTip">
                    <template v-if="deployedAgo"><span class="hidden @md:inline">deployed </span>{{ deployedAgo }}</template>
                    <template v-else>{{ since }}</template>
                </span>
            </span>
        </template>
    </Row>
</template>
