<!-- THE INDEX: everything, what needs somebody, what is stopped, then each computer and each repository's pipeline. It is a
     way around the page, never a step before it: the page opens on everything. A computer says all of itself in its two
     lines: how it stands, what runs there by name (the ones in trouble first, in their ink) and the room it has left, so
     nothing has to be unfolded to be read (2026-12-25: until then a chevron, a count, and a tree behind them). Only while
     a stack is open do the names under its computer become rows, so the ones beside it are a press away. Typing finds
     across all of them. Too narrow for a column, it is a picker over the list, and the way back over an open stack. -->
<script setup lang="ts">
import { Button, Icon, type IconName, type NavGroup, NavRail, Picker, type PickerOptions, Row, SearchBar, SkeletonRows, toneInk, useCompact } from "@intentic/extension-ui";
import { computed } from "vue";
import { type Estate, holds, type MachinePart, machineTone, type NeedTone, placeWords, type Scope, scopeOf, showOf, type StackPart, tallyOf, viewOf } from "../estate";
import { lasting, roomOf, tightest } from "../room";
import { machineMark, stackMark } from "./marks";
import RoomGauge from "./RoomGauge.vue";
import { percentLeft } from "./roomWords";
import StateMark from "./StateMark.vue";

const { estate, scope, openKey, repos, reading } = defineProps<{
    estate: Estate;
    scope: Scope;
    openKey: string | undefined;
    /** The repositories that declare stacks, with how many each. */
    repos: readonly { readonly repo: string; readonly stacks: number }[];
    /** The computers are still being read. */
    reading: boolean;
}>();
const query = defineModel<string>(`query`, { required: true });
const emit = defineEmits<{ scope: [scope: Scope]; open: [part: StackPart]; close: []; find: [] }>();

const compact = useCompact();
const searching = computed(() => query.value.trim() !== ``);
const tally = computed(() => tallyOf(estate));

interface Entry {
    readonly key: string;
    readonly label: string;
    readonly scope: Scope;
    readonly count: number;
    readonly tone: NeedTone | undefined;
    readonly icon?: IconName;
    /** The computer it leads to. */
    readonly machine?: MachinePart;
}
const whole = computed<Entry[]>(() => [
    { key: `all`, label: `All stacks`, icon: `boxes`, scope: { kind: `all` }, count: tally.value.all, tone: undefined },
    { key: `needs`, label: `Needs attention`, icon: `exclamation-circle`, scope: { kind: `needs` }, count: tally.value.needs, tone: tally.value.worst },
    ...(tally.value.stopped === 0 && scope.kind !== `stopped`
        ? []
        : [{ key: `stopped`, label: `Stopped`, icon: `stop`, scope: { kind: `stopped` }, count: tally.value.stopped, tone: undefined } satisfies Entry]),
]);
const computers = computed<Entry[]>(() =>
    estate.machines.map((machine) => ({
        key: machine.key,
        label: machine.name,
        scope: { kind: `computer`, key: machine.key },
        count: machine.stacks.length + machine.resting.length,
        tone: machineTone(machine),
        machine,
    })),
);
const pipelines = computed<Entry[]>(() =>
    repos.map(({ repo, stacks }) => ({ key: `repo:${repo}`, label: repo, icon: `pipelines`, scope: { kind: `repo`, repo }, count: stacks, tone: undefined })),
);

/** A line of the index: a place, or a stack under the computer it unfolds. */
type Line = { readonly key: string; readonly entry: Entry; readonly part?: undefined } | { readonly key: string; readonly part: StackPart; readonly entry?: undefined };

const unfolded = (entry: Entry): boolean => entry.machine !== undefined && holds(entry.machine, openKey);
const linesOf = (entry: Entry): Line[] => [
    { key: entry.key, entry },
    ...(entry.machine === undefined || !unfolded(entry) ? [] : [...entry.machine.stacks, ...entry.machine.resting].map((part): Line => ({ key: part.key, part }))),
];
const groups = computed<NavGroup<Line>[]>(() => {
    if (reading) {
        return [];
    }
    if (searching.value) {
        return viewOf(estate, scope, query.value).map((view) => ({ key: view.machine.key, label: view.machine.name, items: view.stacks.map((part) => ({ key: part.key, part })) }));
    }
    return [
        { key: `whole`, items: whole.value.flatMap(linesOf) },
        { key: `computers`, label: `Computers`, items: computers.value.flatMap(linesOf) },
        ...(pipelines.value.length === 0 ? [] : [{ key: `pipelines`, label: `Pipelines`, items: pipelines.value.flatMap(linesOf) }]),
    ];
});

const picked = (entry: Entry): boolean => openKey === undefined && !searching.value && showOf(entry.scope) === showOf(scope);
const go = (next: Scope): void => {
    query.value = ``;
    emit(`scope`, next);
};

// The same index as one control. A picker has neither a point nor a bar to draw, so it says both in words.
const show = computed({ get: () => showOf(scope) ?? ``, set: (value: string) => go(scopeOf(value)) });
const optionOf = (entry: Entry) => {
    const least = tightest(lasting(roomOf(entry.machine?.server)));
    return {
        value: showOf(entry.scope) ?? ``,
        label: entry.label,
        description: [
            entry.machine === undefined ? String(entry.count) : (placeWords(entry.machine) ?? `${entry.count} ${entry.count === 1 ? `stack` : `stacks`}`),
            ...(least === undefined ? [] : [`${percentLeft(least)} free`]),
            ...(entry.tone === undefined || entry.key === `needs` || entry.machine?.reachable === false ? [] : [`needs attention`]),
        ].join(`, `),
    };
};
const options = computed<PickerOptions<string>>(() => [
    { options: whole.value.map(optionOf) },
    { label: `Computers`, options: computers.value.map(optionOf) },
    ...(pipelines.value.length === 0 ? [] : [{ label: `Pipelines`, options: pipelines.value.map(optionOf) }]),
]);
</script>

<template>
    <div v-if="compact" class="flex min-w-0 items-center gap-2">
        <Button v-if="openKey !== undefined" label="All stacks" size="small" tier="quiet" @click="emit(`close`)">
            <template #icon><Icon name="arrow-left" /></template>
        </Button>
        <template v-else>
            <Picker v-model="show" :options="options" aria-label="What to show" header="Show" class="min-w-0 flex-1" />
            <SearchBar v-model="query" variant="field" clearable class="min-w-0 flex-1" placeholder="Find a stack" aria-label="Find a stack, service or commit" @keydown.enter="emit(`find`)" />
        </template>
    </div>

    <NavRail v-else aria-label="Computers and stacks" :groups="groups">
        <template #pinned>
            <SearchBar
                v-model="query"
                variant="field"
                clearable
                shortcut="/"
                placeholder="Find a stack or service"
                aria-label="Find a stack, service or commit"
                @keydown.enter="emit(`find`)"
            />
        </template>

        <template #empty>
            <SkeletonRows v-if="reading" :rows="7" density="dense" />
            <p v-else-if="searching" class="px-2.5 py-2 text-xs text-muted">No matches</p>
        </template>

        <template #row="{ item: line }">
            <Row
                v-if="line.entry?.machine"
                :key="line.key"
                as="button"
                density="dense"
                class="rounded-md"
                :selected="picked(line.entry)"
                @click="go(line.entry.scope)"
            >
                <template #lead="{ mark }"><StateMark :look="machineMark(line.entry.machine)" :mark="mark" /></template>
                <!-- The gauge ends the name's own line, so the names under it have the whole width. -->
                <template #title>
                    <span class="flex min-w-0 items-center gap-3">
                        <span class="min-w-0 flex-1 truncate" v-tooltip.overflow="line.entry.label">{{ line.entry.label }}</span>
                        <RoomGauge :name="line.entry.label" :rooms="roomOf(line.entry.machine.server)" />
                    </span>
                </template>
                <template v-if="!unfolded(line.entry)" #description>
                    <span v-if="placeWords(line.entry.machine)" class="block truncate text-subtle" v-tooltip.right="line.entry.machine.reason">
                        {{ placeWords(line.entry.machine) }}
                    </span>
                    <span v-else class="block truncate text-subtle" v-tooltip.overflow="line.entry.machine.stacks.map((part) => part.name).join(`, `)">
                        <template v-for="(part, index) in line.entry.machine.stacks" :key="part.key"
                            ><span :class="part.tone === undefined ? `` : toneInk(part.tone)">{{ part.name }}</span
                            >{{ index < line.entry.machine.stacks.length - 1 ? `, ` : `` }}</template
                        >
                    </span>
                </template>
            </Row>
            <Row
                v-else-if="line.entry"
                :key="line.key"
                as="button"
                density="dense"
                class="rounded-md"
                :title="line.entry.label"
                :icon="line.entry.icon"
                :selected="picked(line.entry)"
                @click="go(line.entry.scope)"
            >
                <template #meta>
                    <span class="flex items-center gap-1.5">
                        <span
                            v-if="line.entry.tone"
                            class="size-1.5 rounded-full"
                            :class="line.entry.tone === `danger` ? `bg-danger` : `bg-warning`"
                            role="img"
                            aria-label="needs attention"
                        />
                        {{ line.entry.count }}
                    </span>
                </template>
            </Row>
            <Row
                v-else-if="line.part"
                :key="line.key"
                as="button"
                density="dense"
                class="rounded-md"
                :class="[searching ? `` : `pl-6`, line.part.resting ? `opacity-60` : ``]"
                :title="line.part.name"
                :selected="line.part.key === openKey"
                @click="emit(`open`, line.part)"
            >
                <template #lead="{ mark }"><StateMark :look="stackMark(line.part)" :mark="mark" :owner="line.part.owner" /></template>
            </Row>
        </template>
    </NavRail>
</template>
