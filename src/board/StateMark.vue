<!-- How a stack or a computer stands, on the corner of its picture, the way a person's presence sits on their face
     (2026-12-29, the owner: "dot indicating status as beginning of row is bad. Such dot should rather be on some icon"; until
     then it stood alone at the head of every row, a point with nothing to belong to). All well is a quiet green point,
     broken and waiting are a glyph in their ink, stopped is an outline, a deploy turns. Its parent is `relative`. -->
<script setup lang="ts">
import { Icon, toneDot, toneInk } from "@intentic/extension-ui";
import type { MarkLook } from "./marks";

const { look, ground = `card` } = defineProps<{
    look: MarkLook;
    /** What the picture stands on, cut out around the mark so a hollow or a pale one still reads. */
    ground?: `card` | `canvas` | `none`;
}>();

const GROUND = { card: `bg-card`, canvas: `bg-canvas`, none: `` } as const;
</script>

<template>
    <span
        role="img"
        :aria-label="look.word"
        class="pointer-events-none absolute -right-1 -bottom-1 flex size-3.5 items-center justify-center rounded-full"
        :class="GROUND[ground]"
    >
        <Icon v-if="look.kind === `busy`" name="spinner" spin class="text-2xs" :class="toneInk(`info`)" />
        <Icon v-else-if="look.kind === `danger` || look.kind === `warning`" name="exclamation-circle" class="text-xs" :class="toneInk(look.kind)" />
        <span v-else-if="look.kind === `up`" :class="toneDot(`success`, `size-2 rounded-full`)" />
        <span v-else-if="look.kind === `off`" class="size-2 rounded-full border border-subtle" />
        <span v-else-if="look.kind === `away`" :class="toneDot(`warning`, `size-2 rounded-full`)" />
        <span v-else :class="toneDot(`neutral`, `size-2 rounded-full`)" />
    </span>
</template>
