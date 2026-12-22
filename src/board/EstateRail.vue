<!-- THE INDEX: everything, what needs somebody, what is stopped, then each computer and each repository's pipeline, with
     counts, and a point where something is wrong. It is a way around the page, never a step before it: the page opens on
     everything. The computer being read unfolds into its stacks, so the ones beside the open stack are a press away and
     the others stay one line each, however many there are. Typing finds across all of them. Too narrow for a column, it
     is a picker over the list, and the way back over an open stack. -->
<script setup lang="ts">
import { Button, Icon, type IconName, type NavGroup, NavRail, Picker, type PickerOptions, Row, SearchBar, SkeletonRows, useCompact } from "@intentic/extension-ui";
import { computed } from "vue";
import { type Estate, holds, type MachinePart, machineTone, type NeedTone, type Scope, scopeOf, showOf, type StackPart, tallyOf, viewOf } from "../estate";
import StackMark from "./StackMark.vue";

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
const places = computed(() => new Map(estate.machines.map((machine) => [machine.key, machine])));

interface Entry {
    readonly key: string;
    readonly label: string;
    readonly scope: Scope;
    readonly count: number;
    readonly tone: NeedTone | undefined;
    readonly icon?: IconName;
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
    })),
);
const pipelines = computed<Entry[]>(() =>
    repos.map(({ repo, stacks }) => ({ key: `repo:${repo}`, label: repo, icon: `pipelines`, scope: { kind: `repo`, repo }, count: stacks, tone: undefined })),
);

/** A line of the index: a place, or a stack under the computer it unfolds. */
type Line = { readonly key: string; readonly entry: Entry; readonly part?: undefined } | { readonly key: string; readonly part: StackPart; readonly entry?: undefined };

const unfolded = (machine: MachinePart): boolean => (openKey === undefined ? scope.kind === `computer` && scope.key === machine.key : holds(machine, openKey));
const linesOf = (entry: Entry): Line[] => {
    const machine = places.value.get(entry.key);
    return [
        { key: entry.key, entry },
        ...(machine === undefined || !unfolded(machine) ? [] : [...machine.stacks, ...machine.resting].map((part): Line => ({ key: part.key, part }))),
    ];
};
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

// The same index as one control. A picker has no point to draw, so a computer in trouble says it in words.
const show = computed({ get: () => showOf(scope) ?? ``, set: (value: string) => go(scopeOf(value)) });
const optionOf = (entry: Entry) => ({
    value: showOf(entry.scope) ?? ``,
    label: entry.label,
    description: entry.tone === undefined || entry.key === `needs` ? String(entry.count) : `${entry.count}, needs attention`,
});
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
                v-if="line.entry"
                :key="line.key"
                as="button"
                density="dense"
                class="rounded-md"
                :title="line.entry.label"
                :icon="line.entry.icon"
                :selected="picked(line.entry)"
                @click="go(line.entry.scope)"
            >
                <!-- A computer unfolds into its stacks, so its mark is the fold; one with nothing on it has none to open. -->
                <template v-if="line.entry.icon === undefined" #lead="{ mark }">
                    <span class="flex shrink-0 items-center justify-center" :style="{ width: `${mark}px` }" aria-hidden="true">
                        <Icon
                            v-if="line.entry.count > 0"
                            name="chevron-right"
                            class="text-2xs text-subtle transition-transform"
                            :class="places.get(line.key) && unfolded(places.get(line.key)!) ? `rotate-90` : ``"
                        />
                    </span>
                </template>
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
                <template #lead="{ mark }"><StackMark :part="line.part" :mark="mark" /></template>
            </Row>
        </template>
    </NavRail>
</template>
