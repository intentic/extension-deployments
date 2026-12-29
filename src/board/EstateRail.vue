<!-- THE INDEX: everything, what needs somebody, what has a newer image, what is stopped, then each computer and each
     repository's pipeline. It is a way around the page, never a step before it: the page opens on everything. The one number
     on it is the rail tile's (badge.ts, 2026-12-29: until then every row counted what it holds, and none of those was the
     number that had led here): a row wears its own part of it, and the heading it leads to wears the same. A row with
     nothing new has no number, only a point where something stands wrong. A computer is one line: how it stands, its name
     and the room it has left. What runs there is the page's to list (until 2026-12-29 its stacks stood under it by name, and
     as rows while one was open): an open stack lights its computer, which is the way back to the ones beside it. Typing
     finds across all of them. Too narrow for a column, it is a picker over the list, and the way back over an open stack. -->
<script setup lang="ts">
import type { ViewBadge } from "@intentic/extension-api";
import { Button, Icon, type IconName, type NavGroup, NavRail, Picker, type PickerOptions, Row, SearchBar, SkeletonRows, toneDot, useCompact } from "@intentic/extension-ui";
import { computed } from "vue";
import {
    awayWords,
    type Estate,
    holds,
    machineBadge,
    type MachinePart,
    machineTone,
    needsBadge,
    type NeedTone,
    type Scope,
    scopeOf,
    showOf,
    type StackPart,
    standingOf,
    updatesBadge,
    viewOf,
    wholeOf,
} from "../estate";
import { lasting, roomOf, tightest } from "../room";
import BadgeChip from "./BadgeChip.vue";
import { machineMark, stackMark } from "./marks";
import RoomGauge from "./RoomGauge.vue";
import { percentLeft } from "./roomWords";
import StateMark from "./StateMark.vue";

const { estate, scope, openKey, repos, reading } = defineProps<{
    estate: Estate;
    scope: Scope;
    openKey: string | undefined;
    /** The repositories that declare stacks. */
    repos: readonly string[];
    /** The computers are still being read. */
    reading: boolean;
}>();
const query = defineModel<string>(`query`, { required: true });
const emit = defineEmits<{ scope: [scope: Scope]; open: [part: StackPart]; close: []; find: [] }>();

const compact = useCompact();
const searching = computed(() => query.value.trim() !== ``);
const standing = computed(() => standingOf(estate));

interface Entry {
    readonly key: string;
    readonly label: string;
    readonly scope: Scope;
    /** Its part of the rail tile's badge. */
    readonly badge?: ViewBadge | undefined;
    /** What stands wrong there, new or not. */
    readonly tone?: NeedTone | undefined;
    readonly icon?: IconName;
    /** The computer it leads to. */
    readonly machine?: MachinePart;
}
const whole = computed<Entry[]>(() => [
    { key: `all`, label: `All stacks`, icon: `boxes`, scope: { kind: `all` } },
    { key: `needs`, label: `Needs attention`, icon: `exclamation-circle`, scope: { kind: `needs` }, badge: needsBadge(estate), tone: standing.value.worst },
    ...(standing.value.updates || scope.kind === `updates`
        ? [{ key: `updates`, label: `Updates`, icon: `arrow-circle-up`, scope: { kind: `updates` }, badge: updatesBadge(estate) } satisfies Entry]
        : []),
    ...(standing.value.stopped || scope.kind === `stopped` ? [{ key: `stopped`, label: `Stopped`, icon: `stop`, scope: { kind: `stopped` } } satisfies Entry] : []),
]);
const computers = computed(() =>
    estate.machines.map((machine) => ({
        key: machine.key,
        label: machine.name,
        scope: { kind: `computer`, key: machine.key } as const,
        badge: machineBadge(wholeOf(machine)),
        tone: machineTone(machine),
        machine,
    })),
);
// The chips stand in a column of their own past the gauges, there only while a computer has one.
const chips = computed(() => computers.value.some((entry) => entry.badge !== undefined));
const pipelines = computed<Entry[]>(() => repos.map((repo) => ({ key: `repo:${repo}`, label: repo, icon: `pipelines`, scope: { kind: `repo`, repo } })));

/** A line of the index: a place, or a stack a search found. */
type Line = { readonly key: string; readonly entry: Entry; readonly part?: undefined } | { readonly key: string; readonly part: StackPart; readonly entry?: undefined };

const lineOf = (entry: Entry): Line => ({ key: entry.key, entry });
const groups = computed<NavGroup<Line>[]>(() => {
    if (reading) {
        return [];
    }
    if (searching.value) {
        return viewOf(estate, scope, query.value).map((view) => ({ key: view.machine.key, label: view.machine.name, items: view.stacks.map((part) => ({ key: part.key, part })) }));
    }
    return [
        { key: `whole`, items: whole.value.map(lineOf) },
        { key: `computers`, label: `Computers`, items: computers.value.map(lineOf) },
        ...(pipelines.value.length === 0 ? [] : [{ key: `pipelines`, label: `Pipelines`, items: pipelines.value.map(lineOf) }]),
    ];
});

const picked = (entry: Entry): boolean => {
    if (searching.value) {
        return false;
    }
    return openKey === undefined ? showOf(entry.scope) === showOf(scope) : entry.machine !== undefined && holds(entry.machine, openKey);
};
const go = (next: Scope): void => {
    query.value = ``;
    emit(`scope`, next);
};

// The same index as one control. A picker has neither a chip, a point nor a bar to draw, so it says them in words.
const show = computed({ get: () => showOf(scope) ?? ``, set: (value: string) => go(scopeOf(value)) });
const optionOf = (entry: Entry) => {
    const away = entry.machine === undefined ? undefined : awayWords(entry.machine);
    const least = tightest(lasting(roomOf(entry.machine?.server)));
    const count = entry.badge?.count ?? 0;
    const said = [
        ...(away === undefined ? [] : [away]),
        ...(count > 0 ? [`${count} new`] : entry.tone === undefined || entry.key === `needs` || away !== undefined ? [] : [`needs attention`]),
        ...(least?.tone === undefined ? [] : [`${percentLeft(least)} free`]),
    ];
    return { value: showOf(entry.scope) ?? ``, label: entry.label, ...(said.length === 0 ? {} : { description: said.join(`, `) }) };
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
                <!-- All on the name's own line: a row's meta drops under it once there is a figure, a bar, a turning mark and a chip. -->
                <template #title>
                    <span class="flex min-w-0 items-center gap-2">
                        <span class="min-w-0 flex-1 truncate" v-tooltip.overflow="line.entry.label">{{ line.entry.label }}</span>
                        <span v-if="awayWords(line.entry.machine)" class="shrink-0 text-2xs font-normal text-subtle" v-tooltip.right="line.entry.machine.reason">{{ awayWords(line.entry.machine) }}</span>
                        <RoomGauge v-else :name="line.entry.label" :rooms="roomOf(line.entry.machine.server)" />
                        <span v-if="chips" class="flex min-w-5 shrink-0 justify-end"><BadgeChip :badge="line.entry.badge" /></span>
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
                <template v-if="line.entry.badge || line.entry.tone" #meta>
                    <BadgeChip v-if="line.entry.badge" :badge="line.entry.badge" />
                    <span v-else-if="line.entry.tone" class="size-1.5 rounded-full" :class="toneDot(line.entry.tone)" role="img" aria-label="something stands wrong" />
                </template>
            </Row>
            <Row
                v-else-if="line.part"
                :key="line.key"
                as="button"
                density="dense"
                class="rounded-md"
                :class="line.part.resting ? `opacity-60` : ``"
                :title="line.part.name"
                :selected="line.part.key === openKey"
                @click="emit(`open`, line.part)"
            >
                <template #lead="{ mark }"><StateMark :look="stackMark(line.part)" :mark="mark" :owner="line.part.owner" /></template>
            </Row>
        </template>
    </NavRail>
</template>
