<!-- How much room a computer has left, in one quiet line: the memory or disk that is free, which is the question a reader
     brings to it, beside a short bar of what is used. It wears its own ink only near full (usage.ts), and
     red only for the disk: memory and CPU run high on a computer that is simply working. What is used, and
     of how much, is on hover; a Komodo that reports percents alone says those. A phone keeps the figure and drops the
     bar. -->
<script setup lang="ts">
import { formatBytes, formatPercent, toneInk } from "@intentic/extension-ui";
import { computed } from "vue";
import { usageTone } from "../usage";

const { label, used, total, percent, critical } = defineProps<{
    label: string;
    used?: number;
    total?: number;
    percent?: number;
    /** Full is a breakage here, not a busy moment. */
    critical?: boolean;
}>();

const measured = computed(() => (total !== undefined && total > 0 && used !== undefined ? { used, total } : undefined));
const share = computed(() => (measured.value === undefined ? percent : (measured.value.used / measured.value.total) * 100));
const tone = computed(() => {
    const level = share.value === undefined ? undefined : usageTone(share.value);
    return level === `danger` && !critical ? `warning` : level;
});
const value = computed(() =>
    measured.value === undefined ? `${formatPercent(share.value ?? 0)} used` : `${formatBytes(Math.max(0, measured.value.total - measured.value.used))} free`,
);
const tip = computed(() => (measured.value === undefined ? undefined : `${formatBytes(measured.value.used)} of ${formatBytes(measured.value.total)} used`));
const fill = computed(() => (tone.value === `danger` ? `bg-danger` : tone.value === `warning` ? `bg-warning` : `bg-content/40`));
</script>

<template>
    <span v-if="share !== undefined" class="inline-flex items-center gap-2 text-2xs whitespace-nowrap text-subtle" v-tooltip.top="tip">
        {{ label }}
        <span class="hidden h-1 w-12 overflow-hidden rounded-full bg-content/10 @md:block" aria-hidden="true">
            <span class="block h-full rounded-full" :class="fill" :style="{ width: `${Math.min(100, share).toFixed(1)}%` }" />
        </span>
        <span class="tabular-nums" :class="tone === undefined ? `` : toneInk(tone)">{{ value }}</span>
    </span>
</template>
