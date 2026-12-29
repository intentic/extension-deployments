<!-- ONE STACK AS A ROW, in three columns the eye can run down: what it is (its logo with its state on the corner, its name,
     and one line of what it is for), what it is made of, and since when. What is wrong takes the line under the name, in
     full, with the reason it was given: said once, here. What the badge that led here counted is marked on it: a breakage
     "New", a newer image "Update". One press opens the stack. -->
<script setup lang="ts">
import { Icon, Row, StatusBadge, timeAgo, toneInk, useNow } from "@intentic/extension-ui";
import { computed } from "vue";
import { brokeSince, type Problem, type StackPart, updatable } from "../estate";
import { purposeOf, sinceOf } from "../stackWords";
import ServiceStrip from "./ServiceStrip.vue";
import SinceLine from "./SinceLine.vue";
import StackFace from "./StackFace.vue";

const { part, agent } = defineProps<{
    part: StackPart;
    /** An agent this board started is on it. */
    agent?: boolean;
}>();
const emit = defineEmits<{ press: [] }>();

const now = useNow(true, 60_000);
const broke = computed(() => brokeSince(part));
const newImage = computed(() => part.news.some((incident) => incident.tone === `info`));
const purpose = computed(() => purposeOf(part));
const since = computed(() => sinceOf(part, now.value));

const wordsOf = (problem: Problem): string => (problem.at === undefined ? problem.words : `${problem.words} ${timeAgo(problem.at, { days: true })}`);
</script>

<template>
    <Row as="button" lead="face" @click="emit(`press`)">
        <template #lead="{ mark }"><StackFace :part="part" :size="mark" /></template>
        <template #title>
            <span class="flex min-w-0 items-baseline gap-2">
                <span class="min-w-0 truncate" :class="part.resting ? `` : `text-content`" v-tooltip.overflow="part.name">{{ part.name }}</span>
                <Icon v-if="agent" name="sparkles" class="shrink-0 text-2xs text-primary-500" v-tooltip.top="`An agent is on it`" aria-label="An agent is on it" />
                <StatusBadge v-if="broke" class="shrink-0" :variant="part.tone ?? `warning`" loud size="xs" label="New" />
                <!-- Not seen yet, it wears the ink of the chip that counted it. -->
                <StatusBadge v-if="updatable(part)" class="shrink-0" :variant="newImage && !broke ? `primary` : `info`" :loud="newImage && !broke" size="xs" icon="arrow-circle-up" label="Update" />
            </span>
        </template>
        <template v-if="part.problems.length > 0 || purpose" #description>
            <span v-if="part.problems.length > 0" class="flex min-w-0 flex-col gap-0.5">
                <span v-for="problem in part.problems" :key="problem.words" class="flex min-w-0 items-baseline gap-x-2">
                    <span class="shrink-0" :class="toneInk(part.tone ?? `warning`)">{{ wordsOf(problem) }}</span>
                    <span v-if="problem.cause" class="min-w-0 truncate" v-tooltip.overflow="problem.cause">{{ problem.cause }}</span>
                </span>
            </span>
            <span v-else class="block truncate text-subtle" v-tooltip.overflow="purpose">{{ purpose }}</span>
        </template>
        <template #meta>
            <span class="flex items-center gap-4">
                <span v-if="part.services.length > 1" class="hidden w-36 shrink-0 @md:flex"><ServiceStrip :part="part" /></span>
                <span class="flex w-20 shrink-0"><SinceLine v-if="since" :since="since" /></span>
            </span>
        </template>
    </Row>
</template>
