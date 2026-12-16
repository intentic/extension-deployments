<!-- WHAT CHANGED, AS A TAPE (tape.ts says why): a lane per stack that moved in the window, red where an incident was open,
     a mark at each deploy, failure, rollback, press and breakage; an agent's marks are diamonds. A dashed line says when the
     reader last looked, so what is new since reads without a count. A lane's name opens its stack. -->
<script setup lang="ts">
import { Button, formatClock, formatDayMonth, formatTimestamp, SegmentedControl } from "@intentic/extension-ui";
import { computed, ref } from "vue";
import { along, type MarkKind, type Tape, type TapeLane, type TapeMark, TAPE_WINDOWS, type TapeWindow, ticksOf } from "../tape";

const { tape, seenAt, machineOf } = defineProps<{
    tape: Tape;
    seenAt: number | undefined;
    /** The computer a lane's stack runs on, said under its name. */
    machineOf: (lane: TapeLane) => string | undefined;
}>();
const window = defineModel<TapeWindow>(`window`, { required: true });
const emit = defineEmits<{ open: [lane: TapeLane] }>();

const windows = TAPE_WINDOWS.map((value) => ({ value, label: value }));
// The busiest dozen first; the rest a press away.
const MAX = 12;
const all = ref(false);
const lanes = computed(() => (all.value ? tape.lanes : tape.lanes.slice(0, MAX)));
const more = computed(() => tape.lanes.length - lanes.value.length);

const LABEL = `10rem`;
// Where a moment sits across the tracks, which start after the lanes' names.
const across = (at: number): string => `calc(${LABEL} + (100% - ${LABEL}) * ${along(tape, at).toFixed(4)})`;
const pos = (at: number) => ({ left: `${(along(tape, at) * 100).toFixed(2)}%` });
const span = (from: number, to: number) => ({ left: `${(along(tape, from) * 100).toFixed(2)}%`, width: `${Math.max(0.4, (along(tape, to) - along(tape, from)) * 100).toFixed(2)}%` });

const FILL: Record<MarkKind, string> = {
    deployed: `bg-success`,
    failed: `bg-danger`,
    "rolled-back": `bg-warning`,
    refused: `border border-warning bg-card`,
    deploying: `bg-info`,
    pressed: `bg-content/40`,
    broke: `bg-danger`,
    recovered: `bg-success`,
};
// An edge in the lane's health is a tick; an act on the stack is a dot, a diamond when an agent did it.
const shape = (mark: TapeMark): string => {
    if (mark.kind === `broke` || mark.kind === `recovered`) {
        return `h-3 w-0.5 rounded-full`;
    }
    return mark.by === `agent` ? `size-2.5 rotate-45 rounded-none` : `size-2.5 rounded-full`;
};
const tip = (mark: TapeMark): string => [`${formatTimestamp(mark.at)} · ${mark.title}`, mark.detail].filter((line) => line !== undefined && line !== ``).join(`\n`);

// A label centred on a tick at either end would hang past the tape, so those two stay unlabelled.
const ticks = computed(() => ticksOf(tape, window.value).filter((at) => along(tape, at) > 0.04 && along(tape, at) < 0.96));
const tickLabel = (at: number): string => (window.value === `1h` || window.value === `24h` ? formatClock(at) : formatDayMonth(at));
const seen = computed(() => (seenAt !== undefined && seenAt > tape.from && seenAt < tape.to ? seenAt : undefined));
</script>

<template>
    <section class="flex min-w-0 flex-col gap-2" aria-label="What changed">
        <header class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <h2 class="text-sm font-medium text-content">What changed</h2>
            <SegmentedControl v-model="window" :options="windows" size="xs" aria-label="How far back" />
            <span class="flex-1" />
            <span class="inline-flex items-center gap-1.5 text-2xs text-subtle">
                <span class="size-2 rotate-45 rounded-none bg-content/50" aria-hidden="true" />
                by an agent
            </span>
        </header>

        <p v-if="lanes.length === 0" class="py-3 text-xs text-muted">Nothing deployed, failed or went down in the last {{ window }}.</p>

        <div v-else class="relative flex min-w-0 flex-col" :class="seen === undefined ? `` : `pt-4`">
            <div v-for="lane in lanes" :key="lane.key" class="flex min-w-0 items-center" :style="{ height: `1.75rem` }">
                <button
                    type="button"
                    class="flex min-w-0 shrink-0 flex-col items-start pr-3 text-left hover:text-content"
                    :style="{ width: LABEL }"
                    @click="emit(`open`, lane)"
                >
                    <span class="w-full truncate text-xs text-content">{{ lane.stack }}</span>
                    <span v-if="machineOf(lane)" class="w-full truncate text-2xs leading-tight text-subtle">{{ machineOf(lane) }}</span>
                </button>
                <div class="relative h-full min-w-0 flex-1">
                    <span class="absolute inset-x-0 top-1/2 h-px bg-line" aria-hidden="true" />
                    <span
                        v-for="(stretch, index) in lane.spans"
                        :key="`span-${index}`"
                        class="absolute top-1/2 h-1 -translate-y-1/2 rounded-full bg-danger/50"
                        :style="span(stretch.from, stretch.to)"
                        aria-hidden="true"
                    />
                    <span
                        v-for="(mark, index) in lane.marks"
                        :key="`mark-${index}`"
                        class="absolute top-1/2 -translate-x-1/2 -translate-y-1/2"
                        :class="[FILL[mark.kind], shape(mark)]"
                        :style="pos(mark.at)"
                        role="img"
                        :aria-label="tip(mark)"
                        v-tooltip.top="tip(mark)"
                    />
                </div>
            </div>
            <!-- When the reader last looked, across every lane. -->
            <span
                v-if="seen !== undefined"
                class="pointer-events-none absolute inset-y-0 border-l border-dashed border-accent"
                :style="{ left: across(seen) }"
                aria-hidden="true"
            />
            <!-- Its words at the line's head, on the side with room. -->
            <span
                v-if="seen !== undefined"
                class="pointer-events-none absolute top-0 whitespace-nowrap text-2xs leading-4 text-accent"
                :class="along(tape, seen) > 0.75 ? `-translate-x-full pr-1` : `pl-1`"
                :style="{ left: across(seen) }"
                aria-hidden="true"
                >you last looked</span
            >
        </div>

        <div v-if="lanes.length > 0" class="relative h-4 min-w-0 text-2xs text-subtle" aria-hidden="true">
            <span v-for="at in ticks" :key="at" class="absolute -translate-x-1/2 tabular-nums" :style="{ left: across(at) }">{{ tickLabel(at) }}</span>
        </div>
        <Button v-if="more > 0" class="self-start" :label="`${more} more`" size="small" tier="quiet" @click="all = true" />
    </section>
</template>
