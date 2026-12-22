<!-- A stack's state as one mark, the same in the index and on the list: a quiet green dot while all is well, so the marks
     that are glyphs are the ones to look at. Broken and waiting differ in ink, stopped is an outline, a deploy turns. -->
<script setup lang="ts">
import { Icon, toneInk } from "@intentic/extension-ui";
import { computed } from "vue";
import type { StackPart } from "../estate";
import { STATE_LOOK } from "../stateVisual";

const { part, mark } = defineProps<{
    part: StackPart;
    /** The row's own lead width, so names line up whatever the mark. */
    mark: number;
}>();
const word = computed(() => (part.deploying ? `deploying` : part.tone === `warning` ? `${STATE_LOOK[part.state].label}, needs attention` : STATE_LOOK[part.state].label));
</script>

<template>
    <span class="flex shrink-0 items-center justify-center" :style="{ width: `${mark}px` }" role="img" :aria-label="word">
        <Icon v-if="part.deploying" name="spinner" spin class="text-xs" :class="toneInk(`info`)" />
        <Icon v-else-if="part.tone !== undefined" name="exclamation-circle" class="text-sm" :class="toneInk(part.tone)" />
        <span v-else-if="part.state === `running`" class="size-1.5 rounded-full bg-success" />
        <span v-else-if="part.state === `stopped`" class="size-1.5 rounded-full border border-subtle" />
        <span v-else class="size-1.5 rounded-full bg-line-strong" />
    </span>
</template>
