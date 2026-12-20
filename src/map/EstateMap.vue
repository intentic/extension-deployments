<!-- THE ESTATE AS ONE PICTURE (estate.ts says why): every computer with stacks as a frame, side by side, and the ones
     with nothing to draw (nothing deployed, unreachable, still reading) as a line of chips under them. Past six computers
     a frame is one line of squares, past forty a square per stack: less of each thing, not everything smaller. Beside an
     open inspector it is the rail: the frames in their compact form, one under another, the open stack's computer at full
     strength and the others faded. Frames keep their places when a state changes; the strip above the map is what puts
     trouble first. -->
<script setup lang="ts">
import { computed } from "vue";
import { carrying, type Density, densityFor, holds, type MachinePart, matches, type StackPart } from "../estate";
import MachineFrame from "./MachineFrame.vue";

const { machines, openKey, query, agents, rail } = defineProps<{
    machines: readonly MachinePart[];
    openKey: string | undefined;
    query: string;
    agents: ReadonlySet<string>;
    rail?: boolean;
}>();
const emit = defineEmits<{ open: [part: StackPart]; retry: [connection: string]; devices: [] }>();

const drawn = computed(() => machines.filter(carrying));
const quiet = computed(() => machines.filter((machine) => !carrying(machine)));
const density = computed<Density>(() => (rail ? `frames` : densityFor(drawn.value.length)));
// The computer the open stack is on; the rest are context beside it.
const openMachine = computed(() => drawn.value.find((machine) => holds(machine, openKey))?.key);

const quietWords = (machine: MachinePart): string => {
    if (machine.reading) {
        return `reading`;
    }
    return machine.reachable ? `nothing deployed` : `can't read`;
};

// The square a stack is in the denser forms: red in trouble, amber with something to see to, blue while it deploys,
// green up, an outline down; ringed when open, faint when not what the reader looks for.
const fill = (part: StackPart): string => {
    if (part.state === `unhealthy` || part.incident) {
        return `bg-danger`;
    }
    if (part.problems.length > 0) {
        return `bg-warning`;
    }
    return { running: `bg-success/70`, deploying: `bg-info`, stopped: `border border-line-strong`, unknown: `bg-line`, unhealthy: `bg-danger` }[part.state];
};
const square = (part: StackPart, machine: MachinePart): string[] => [
    fill(part),
    part.key === openKey ? `ring-2 ring-accent` : ``,
    matches(part, machine.name, query) ? `` : `opacity-30`,
];
const stacksOf = (machine: MachinePart): StackPart[] => [...machine.stacks, ...machine.resting];
</script>

<template>
    <div class="flex min-w-0 flex-col gap-3">
        <!-- Frames: whole, side by side; as the rail, compact and stacked. -->
        <div v-if="density === `frames`" class="flex min-w-0 gap-3" :class="rail ? `flex-col` : `flex-wrap items-start`">
            <MachineFrame
                v-for="machine in drawn"
                :key="machine.key"
                :class="rail ? `` : `min-w-72 flex-1 basis-0`"
                :machine="machine"
                :open-key="openKey"
                :query="query"
                :agents="agents"
                :compact="rail"
                :recede="openMachine !== undefined && machine.key !== openMachine"
                @open="(part) => emit(`open`, part)"
                @retry="emit(`retry`, machine.connection)"
                @devices="emit(`devices`)"
            />
        </div>

        <!-- Lines: a computer per line, a square per stack, worst first. -->
        <div v-else-if="density === `lines`" class="ui-card flex min-w-0 flex-col divide-y divide-line-subtle py-1">
            <div v-for="machine in drawn" :key="machine.key" class="flex min-w-0 items-center gap-3 py-1.5">
                <span class="w-36 shrink-0 truncate text-xs font-medium text-content">{{ machine.name }}</span>
                <span class="flex min-w-0 flex-1 flex-wrap gap-1">
                    <button
                        v-for="part in stacksOf(machine)"
                        :key="part.key"
                        type="button"
                        class="size-3 rounded-sm"
                        :class="square(part, machine)"
                        :aria-label="part.name"
                        v-tooltip.top="[part.name, ...part.problems].join(` · `)"
                        @click="emit(`open`, part)"
                    />
                </span>
            </div>
        </div>

        <!-- Cells: every stack a square, grouped by computer, the groups in a flowing grid. -->
        <div v-else class="flex min-w-0 flex-wrap gap-x-6 gap-y-3">
            <div v-for="machine in drawn" :key="machine.key" class="flex min-w-0 flex-col gap-1">
                <span class="truncate text-2xs text-subtle">{{ machine.name }}</span>
                <span class="flex max-w-48 flex-wrap gap-0.5">
                    <button
                        v-for="part in stacksOf(machine)"
                        :key="part.key"
                        type="button"
                        class="size-2.5 rounded-sm"
                        :class="square(part, machine)"
                        :aria-label="part.name"
                        v-tooltip.top="[part.name, ...part.problems].join(` · `)"
                        @click="emit(`open`, part)"
                    />
                </span>
            </div>
        </div>

        <!-- The computers with nothing to draw, as one line. -->
        <div v-if="!rail && quiet.length > 0" class="flex min-w-0 flex-wrap gap-1.5">
            <button
                v-for="machine in quiet"
                :key="machine.key"
                type="button"
                class="ui-chip inline-flex items-center gap-1.5"
                v-tooltip.top="machine.reachable ? undefined : machine.reason"
                @click="machine.reachable ? undefined : emit(`retry`, machine.connection)"
            >
                <span class="size-1.5 shrink-0 rounded-full" :class="machine.reading ? `bg-line` : machine.reachable ? `bg-success` : `bg-warning`" aria-hidden="true" />
                <span class="text-content">{{ machine.name }}</span>
                <span class="text-subtle">{{ quietWords(machine) }}</span>
            </button>
        </div>
    </div>
</template>
