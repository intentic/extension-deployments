<!-- How a stack or a whole computer stands, as one mark, the same in the index and on the list: a quiet green dot while all
     is well, so the marks that are glyphs are the ones to look at. Broken and waiting differ in ink, stopped (or nothing
     to run) is an outline, a computer that does not answer an amber point, a deploy turns. -->
<script setup lang="ts">
import { Icon, toneInk } from "@intentic/extension-ui";
import type { MarkLook } from "./marks";

const { look, mark } = defineProps<{
    look: MarkLook;
    /** The row's own lead width, so names line up whatever the mark. */
    mark: number;
}>();
</script>

<template>
    <span class="flex shrink-0 items-center justify-center" :style="{ width: `${mark}px` }" role="img" :aria-label="look.word">
        <Icon v-if="look.kind === `busy`" name="spinner" spin class="text-xs" :class="toneInk(`info`)" />
        <Icon v-else-if="look.kind === `danger` || look.kind === `warning`" name="exclamation-circle" class="text-sm" :class="toneInk(look.kind)" />
        <span v-else-if="look.kind === `up`" class="size-1.5 rounded-full bg-success" />
        <span v-else-if="look.kind === `off`" class="size-1.5 rounded-full border border-subtle" />
        <span v-else-if="look.kind === `away`" class="size-1.5 rounded-full bg-warning" />
        <span v-else class="size-1.5 rounded-full bg-line-strong" />
    </span>
</template>
