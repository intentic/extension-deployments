<!-- How a stack or a whole computer stands, as one mark, the same in the index and on the list: a quiet green dot while all
     is well, so the marks that are glyphs are the ones to look at. Broken and waiting differ in ink, stopped (or nothing
     to run) is an outline, a computer that does not answer an amber point, a deploy turns. A stack another sandbox
     deployed is led by that sandbox's logo, and wears the same mark on its corner. -->
<script setup lang="ts">
import { Icon, SandboxMark, toneInk } from "@intentic/extension-ui";
import type { StackPart } from "../estate";
import type { MarkLook } from "./marks";

const { look, mark, owner } = defineProps<{
    look: MarkLook;
    /** The row's own lead width, so names line up whatever the mark. */
    mark: number;
    /** The other sandbox that deployed it (`StackPart.owner`). */
    owner?: StackPart[`owner`];
}>();
</script>

<template>
    <span class="relative flex shrink-0 items-center justify-center" :style="{ width: `${mark}px` }">
        <SandboxMark v-if="owner" :url="owner.url" :size="mark" />
        <!-- On the logo's corner the mark stands on a cut of the page's own ground, so a hollow or a pale one still reads. -->
        <span
            role="img"
            :aria-label="look.word"
            class="flex items-center justify-center"
            :class="owner ? `pointer-events-none absolute -right-1 -bottom-1 size-3 rounded-full bg-card` : ``"
        >
            <Icon v-if="look.kind === `busy`" name="spinner" spin :class="[toneInk(`info`), owner ? `text-2xs` : `text-xs`]" />
            <Icon v-else-if="look.kind === `danger` || look.kind === `warning`" name="exclamation-circle" :class="[toneInk(look.kind), owner ? `text-xs` : `text-sm`]" />
            <span v-else-if="look.kind === `up`" class="size-1.5 rounded-full bg-success" />
            <span v-else-if="look.kind === `off`" class="size-1.5 rounded-full border border-subtle" />
            <span v-else-if="look.kind === `away`" class="size-1.5 rounded-full bg-warning" />
            <span v-else class="size-1.5 rounded-full bg-line-strong" />
        </span>
    </span>
</template>
