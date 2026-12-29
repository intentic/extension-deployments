<!-- THE INDEX: places, and nothing else. Every computer together, then each computer, then each repository's pipeline. Which
     of their stacks are listed (what needs somebody, what is stopped) is asked over the list (StateFilter.vue): until
     2026-12-29 those stood here among the computers, and a computer's line held a mark, a figure of nothing named, two
     unlabelled bars and a chip. Now a line is what the place is (a computer by its OS), its name, and only what is out of
     the ordinary: a mark on its glyph where something stands wrong, "Offline", "Disk low", and its own part of the rail
     tile's number (badge.ts), which leads on to the heading that wears the same. A computer that is fine says nothing. An
     open stack lights its computer. Typing finds across all of them. Too narrow for a column, it is a picker over the list,
     and the way back over an open stack. -->
<script setup lang="ts">
import type { ViewBadge } from "@intentic/extension-api";
import { Button, Icon, type IconName, type NavGroup, NavRail, Picker, type PickerOptions, Row, SearchBar, SkeletonRows, toneInk, useCompact } from "@intentic/extension-ui";
import { computed } from "vue";
import { awayWords, type Estate, holds, machineBadge, type MachinePart, type Scope, scopeOf, showOf, type StackPart, viewOf, wholeOf } from "../estate";
import { roomOf } from "../room";
import BadgeChip from "./BadgeChip.vue";
import { machineGlyph, machineTrouble } from "./marks";
import { roomTip, shortOf } from "./roomWords";
import StackFace from "./StackFace.vue";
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

interface Entry {
    readonly key: string;
    readonly label: string;
    readonly scope: Scope;
    readonly icon: IconName;
    /** Its part of the rail tile's badge. */
    readonly badge?: ViewBadge | undefined;
    /** The computer it leads to. */
    readonly machine?: MachinePart;
}
const everything: Entry = { key: `all`, label: `All stacks`, icon: `boxes`, scope: { kind: `all` } };
const computers = computed(() =>
    estate.machines.map((machine) => ({
        key: machine.key,
        label: machine.name,
        icon: machineGlyph(machine),
        scope: { kind: `computer`, key: machine.key } as const,
        badge: machineBadge(wholeOf(machine)),
        machine,
    })),
);
const pipelines = computed<Entry[]>(() => repos.map((repo) => ({ key: `repo:${repo}`, label: repo, icon: `pipelines`, scope: { kind: `repo`, repo } })));

/** A line of the index: a place, or a stack a search found. */
type Line = { readonly key: string; readonly entry: Entry; readonly part?: undefined } | { readonly key: string; readonly part: StackPart; readonly entry?: undefined };

const lineOf = (entry: Entry): Line => ({ key: entry.key, entry });
const groups = computed<NavGroup<Line>[]>(() => {
    if (reading) {
        return [];
    }
    if (searching.value) {
        return viewOf(estate, scope, `all`, query.value).map((view) => ({ key: view.machine.key, label: view.machine.name, items: view.stacks.map((part) => ({ key: part.key, part })) }));
    }
    return [
        { key: `whole`, items: [lineOf(everything)] },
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

// The same index as one control. A picker has no chip or mark to draw, so it says them in words.
const show = computed({ get: () => showOf(scope) ?? ``, set: (value: string) => go(scopeOf(value)) });
const optionOf = (entry: Entry) => {
    const { machine, badge } = entry;
    const away = machine === undefined ? undefined : awayWords(machine);
    const short = machine === undefined ? undefined : shortOf(roomOf(machine.server));
    const count = badge?.count ?? 0;
    const said = [
        ...(away === undefined ? [] : [away]),
        ...(count > 0 ? [`${count} new`] : machine === undefined || away !== undefined || machineTrouble(machine) === undefined ? [] : [`needs attention`]),
        ...(short === undefined ? [] : [short.words]),
    ];
    return { value: showOf(entry.scope) ?? ``, label: entry.label, icon: entry.icon, ...(said.length === 0 ? {} : { description: said.join(`, `) }) };
};
const options = computed<PickerOptions<string>>(() => [
    { options: [optionOf(everything)] },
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

    <NavRail v-else aria-label="Computers and pipelines" :groups="groups">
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
            <SkeletonRows v-if="reading" :rows="6" density="dense" />
            <p v-else-if="searching" class="px-2.5 py-2 text-xs text-muted">No matches</p>
        </template>

        <template #row="{ item: line }">
            <Row v-if="line.entry" :key="line.key" as="button" density="dense" class="rounded-md" :selected="picked(line.entry)" @click="go(line.entry.scope)">
                <template #lead="{ mark }">
                    <span class="relative flex shrink-0 items-center justify-center" :style="{ width: `${mark}px` }">
                        <Icon
                            :name="line.entry.icon"
                            data-row-icon
                            class="text-base"
                            :class="[picked(line.entry) ? `text-link` : `text-muted`, line.entry.machine && awayWords(line.entry.machine) ? `opacity-50` : ``]"
                        />
                        <!-- News has its chip; what is left for the mark is trouble already seen. -->
                        <StateMark v-if="line.entry.machine && !line.entry.badge && machineTrouble(line.entry.machine)" :look="machineTrouble(line.entry.machine)!" ground="none" />
                    </span>
                </template>
                <!-- All on the name's own line: a row's meta drops under it once there is a word and a chip. -->
                <template #title>
                    <span class="flex min-w-0 items-center gap-2">
                        <span class="min-w-0 flex-1 truncate" v-tooltip.overflow="line.entry.label">{{ line.entry.label }}</span>
                        <template v-if="line.entry.machine">
                            <span v-if="awayWords(line.entry.machine)" class="shrink-0 text-2xs font-normal text-subtle" v-tooltip.right="line.entry.machine.reason">{{ awayWords(line.entry.machine) }}</span>
                            <template v-for="short in [shortOf(roomOf(line.entry.machine.server))]" v-else :key="`short`">
                                <span v-if="short" class="shrink-0 text-2xs font-normal" :class="toneInk(short.tone)" v-tooltip.right="roomTip(line.entry.label, roomOf(line.entry.machine.server))">{{ short.words }}</span>
                            </template>
                        </template>
                        <BadgeChip :badge="line.entry.badge" />
                    </span>
                </template>
            </Row>
            <Row
                v-else-if="line.part"
                :key="line.key"
                as="button"
                density="dense"
                class="rounded-md"
                :title="line.part.name"
                :selected="line.part.key === openKey"
                @click="emit(`open`, line.part)"
            >
                <template #lead><StackFace :part="line.part" :size="20" ground="canvas" /></template>
            </Row>
        </template>
    </NavRail>
</template>
