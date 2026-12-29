<!-- The rail tile's own chip inside the page (badge.ts), for a row of the index and the heading it leads to: the number of
     what is new there, or the mark of a computer nobody could ask, and a turning mark while something deploys. -->
<script setup lang="ts">
import type { ViewBadge } from "@intentic/extension-api";
import { Icon, toneInk, tonePlate } from "@intentic/extension-ui";
import { computed } from "vue";

const { badge } = defineProps<{ badge: ViewBadge | undefined }>();

const words = computed(() => [badge?.tooltip, badge?.running].filter((part) => part !== undefined).join(`, `));
const count = computed(() => badge?.count ?? 0);
</script>

<template>
    <span v-if="badge" class="inline-flex shrink-0 items-center gap-1.5 text-2xs select-none" role="img" :aria-label="words">
        <Icon v-if="badge.running" name="spinner" spin class="text-link" />
        <Icon v-if="badge.mark" name="exclamation-circle" :class="toneInk(badge.tone ?? `info`, `text-base`)" />
        <span
            v-else-if="count > 0"
            :class="tonePlate(badge.tone ?? `info`, `inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full px-1 leading-none font-semibold tabular-nums`)"
            >{{ count > 99 ? `99+` : count }}</span
        >
    </span>
</template>
