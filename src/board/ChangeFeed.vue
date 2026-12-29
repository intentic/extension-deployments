<!-- WHAT CHANGED, IN WORDS (changes.ts says why): newest first under its day, a line each: how it went, to which stack, what
     happened and who did it, when, and why it failed under that. The stacks stand in a column where there is room for one,
     and over what happened where there is not. A rule marks where the reader last looked, so what is new since reads
     without a count. A line opens its stack. -->
<script setup lang="ts">
import { Button, formatClock, formatDayMonth, formatElapsed, formatTimestamp, Icon, type IconName, SegmentedControl, type Tone, toneInk } from "@intentic/extension-ui";
import { computed, ref } from "vue";
import { BY_WORDS, type Change, type ChangeKind, FEED_WINDOWS, type FeedWindow, newSince } from "../changes";
import SeenRule from "./SeenRule.vue";

const { changes, seenAt, placeOf, openable } = defineProps<{
    changes: readonly Change[];
    seenAt: number | undefined;
    /** The computer a change's stack runs on. */
    placeOf: (change: Change) => string | undefined;
    /** Whether its stack is still there to open. */
    openable: (change: Change) => boolean;
}>();
const window = defineModel<FeedWindow>(`window`, { required: true });
const emit = defineEmits<{ open: [change: Change] }>();

const windows = FEED_WINDOWS.map((value) => ({ value, label: value }));
const MAX = 10;
const all = ref(false);
const shown = computed(() => (all.value ? changes : changes.slice(0, MAX)));

const LOOK: Record<ChangeKind, { readonly icon: IconName; readonly tone: Tone; readonly spin?: boolean }> = {
    deployed: { icon: `check-circle`, tone: `success` },
    failed: { icon: `exclamation-circle`, tone: `danger` },
    "rolled-back": { icon: `undo`, tone: `warning` },
    refused: { icon: `ban`, tone: `warning` },
    running: { icon: `spinner`, tone: `info`, spin: true },
    pressed: { icon: `play`, tone: `neutral` },
    broke: { icon: `exclamation-circle`, tone: `danger` },
    recovered: { icon: `check-circle`, tone: `success` },
};

const saidOf = (change: Change): string =>
    [change.what, change.by === undefined ? undefined : BY_WORDS[change.by], change.downFor === undefined ? undefined : `after ${formatElapsed(change.downFor / 1000)}`]
        .filter((part) => part !== undefined)
        .join(` `);

const tipOf = (change: Change) => {
    const place = placeOf(change);
    return {
        title: formatTimestamp(change.at),
        rows: [...(place === undefined ? [] : [{ label: `On`, value: place }]), ...(change.commit === undefined ? [] : [{ label: `Commit`, value: change.commit }])],
    };
};

const dayOf = (at: number): string => {
    const midnight = new Date().setHours(0, 0, 0, 0);
    const daysAgo = Math.ceil((midnight - at) / 86_400_000);
    return daysAgo <= 0 ? `Today` : daysAgo === 1 ? `Yesterday` : formatDayMonth(at);
};

interface Day {
    readonly name: string;
    /** The rule goes over the whole day: its first line is the first one already seen. */
    readonly seen: boolean;
    readonly lines: readonly { readonly change: Change; readonly seen: boolean }[];
}
// The rule goes over the first line the reader has already seen, and over its day where that line opens one; with
// nothing newer there is nothing to mark off.
const days = computed<Day[]>(() => {
    const fresh = newSince(shown.value, seenAt);
    const list: { name: string; seen: boolean; lines: { change: Change; seen: boolean }[] }[] = [];
    for (const [index, change] of shown.value.entries()) {
        const name = dayOf(change.at);
        const seen = fresh > 0 && index === fresh;
        const last = list.at(-1);
        if (last !== undefined && last.name === name) {
            last.lines.push({ change, seen });
        } else {
            list.push({ name, seen, lines: [{ change, seen: false }] });
        }
    }
    return list;
});
</script>

<template>
    <section class="@container flex min-w-0 flex-col gap-3" aria-label="What changed">
        <header class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
            <h2 class="text-sm font-medium text-content">What changed</h2>
            <SegmentedControl v-model="window" :options="windows" size="xs" aria-label="How far back" />
        </header>

        <p v-if="changes.length === 0" class="text-xs text-muted">Nothing deployed, failed or went down in the last {{ window }}.</p>

        <div v-for="day in days" :key="day.name" class="flex min-w-0 flex-col">
            <SeenRule v-if="day.seen" class="pb-3" />
            <h3 class="pb-1 text-2xs text-subtle">{{ day.name }}</h3>
            <template v-for="{ change, seen } in day.lines" :key="change.key">
                <SeenRule v-if="seen" />
                <component
                    :is="openable(change) ? `button` : `div`"
                    :type="openable(change) ? `button` : undefined"
                    class="flex min-w-0 items-baseline gap-2.5 rounded-md py-1.5 text-left text-xs"
                    :class="openable(change) ? `ui-row-select -mx-2 px-2` : ``"
                    @click="openable(change) && emit(`open`, change)"
                >
                    <Icon :name="LOOK[change.kind].icon" :spin="LOOK[change.kind].spin" class="shrink-0" :class="toneInk(LOOK[change.kind].tone)" />
                    <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span class="flex min-w-0 items-baseline justify-between gap-3">
                            <span class="flex min-w-0 flex-1 flex-col gap-x-4 gap-y-0.5 @md:flex-row @md:items-baseline">
                                <span class="min-w-0 shrink-0 truncate font-medium text-content @md:w-48">{{ change.stack }}</span>
                                <span class="min-w-0 truncate text-muted">
                                    {{ saidOf(change) }}
                                    <Icon v-if="change.by === `agent`" name="sparkles" class="text-primary-500" />
                                </span>
                            </span>
                            <span class="shrink-0 text-2xs tabular-nums text-subtle" v-tooltip.top="tipOf(change)">{{ formatClock(change.at) }}</span>
                        </span>
                        <span v-if="change.detail" class="line-clamp-2 text-2xs text-subtle" v-tooltip.overflow="change.detail">{{ change.detail }}</span>
                    </span>
                </component>
            </template>
        </div>
        <Button v-if="changes.length > shown.length" class="self-start" :label="`${changes.length - shown.length} more`" size="small" tier="quiet" @click="all = true" />
    </section>
</template>
