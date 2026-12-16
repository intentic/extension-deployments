<!-- A computer's room in one quiet bar: memory or disk, filled to what is used, worth its own ink only near full (the
     host figures' thresholds, stateVisual.ts). Bytes when the computer reports them, else Komodo's percent. -->
<script setup lang="ts">
import { formatBytes } from "@intentic/extension-ui";
import { computed } from "vue";
import { usageTone } from "../stateVisual";

const { label, used, total, percent } = defineProps<{ label: string; used?: number; total?: number; percent?: number }>();

const share = computed(() => (total !== undefined && total > 0 && used !== undefined ? used / total : percent === undefined ? undefined : percent / 100));
const value = computed(() =>
    total !== undefined && used !== undefined ? `${formatBytes(used)} of ${formatBytes(total)}` : share.value === undefined ? undefined : `${Math.round(share.value * 100)}%`,
);
const fill = computed(() => {
    const tone = share.value === undefined ? undefined : usageTone(share.value * 100);
    return tone === `danger` ? `bg-danger` : tone === `warning` ? `bg-warning` : `bg-content/40`;
});
</script>

<template>
    <div v-if="share !== undefined" class="flex min-w-0 items-center gap-2 text-2xs text-subtle">
        <span class="w-12 shrink-0">{{ label }}</span>
        <span class="block h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-content/10" aria-hidden="true">
            <span class="block h-full rounded-full" :class="fill" :style="{ width: `${(Math.min(1, share) * 100).toFixed(1)}%` }" />
        </span>
        <span class="shrink-0 tabular-nums">{{ value }}</span>
    </div>
</template>
