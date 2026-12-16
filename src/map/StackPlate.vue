<!-- ONE STACK AS A PLATE in its computer's frame: its name and what it runs (a commit and how long ago, else how long it
     has been up), its services as the segments of its edge, and only when something is wrong, what, in its ink. One
     press opens it in the inspector. A plate in trouble is washed in its tone; the open one is ringed. -->
<script setup lang="ts">
import { formatElapsed, Icon, timeAgo, toneInk } from "@intentic/extension-ui";
import { computed } from "vue";
import { plateMeta, type StackPart } from "../estate";
import ServiceBar from "./ServiceBar.vue";

const { part, open, dim, agent, compact } = defineProps<{
    part: StackPart;
    open: boolean;
    /** Out of what the reader is looking for. */
    dim?: boolean;
    /** An agent this board started is on it. */
    agent?: boolean;
    /** The rail beside an open inspector: the name and the edge only. */
    compact?: boolean;
}>();
const emit = defineEmits<{ press: [] }>();

// Spans, never dates: "up 9d" reads at a glance where "up Dec 7, 18:03" has to be worked out.
const meta = computed(() =>
    plateMeta(
        part,
        (at) => timeAgo(at, { days: true }),
        (at) => formatElapsed((Date.now() - at) / 1000),
    ),
);
const trouble = computed(() => part.state === `unhealthy` || part.incident);
const tone = computed(() => (trouble.value ? `danger` : part.problems.length > 0 ? `warning` : undefined));
const wash = computed(() => {
    if (open) {
        return `bg-primary-500/10 ring-1 ring-primary-500/70`;
    }
    if (tone.value === `danger`) {
        return `bg-danger/5 hover:bg-danger/10`;
    }
    return tone.value === `warning` ? `bg-warning/5 hover:bg-warning/10` : `bg-content/5 hover:bg-content/10`;
});
</script>

<template>
    <button
        type="button"
        data-plate
        class="flex w-full min-w-0 flex-col gap-1.5 rounded-lg text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        :class="[wash, compact ? `px-2 py-1.5` : `px-2.5 py-2`, dim ? `opacity-30` : ``]"
        :aria-pressed="open"
        :aria-label="part.name"
        @click="emit(`press`)"
    >
        <span class="flex min-w-0 items-baseline gap-2">
            <span class="min-w-0 truncate font-medium text-content" :class="compact ? `text-xs` : `text-sm`">{{ part.name }}</span>
            <Icon v-if="part.deploying" name="spinner" spin class="shrink-0 self-center text-2xs text-info" />
            <Icon v-if="agent" name="sparkles" class="shrink-0 self-center text-2xs text-primary-500" v-tooltip.top="`An agent is on it`" />
            <span v-if="meta && !compact" class="ml-auto shrink-0 font-mono text-2xs text-subtle">{{ meta }}</span>
        </span>
        <ServiceBar :services="part.services" :stack="part.state" />
        <span v-if="!compact && part.problems.length > 0" class="truncate text-2xs" :class="toneInk(tone ?? `warning`)" v-tooltip.top="part.problems.join(`, `)">
            {{ part.problems[0] }}<template v-if="part.problems.length > 1"> · +{{ part.problems.length - 1 }}</template>
        </span>
    </button>
</template>
