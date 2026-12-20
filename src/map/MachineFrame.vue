<!-- ONE COMPUTER (or one of a Komodo's servers) AS A FRAME: its name and whether we could read it, its stacks as plates
     worst first, the ones stopped on purpose folded into one dashed plate, and its room at its foot. The rail form, beside
     an open inspector, keeps the name and the plates' edges only, and says where the open stack is: its computer at full
     strength, the open plate lit among neighbours that step back, every other computer faded until pointed at. -->
<script setup lang="ts">
import { Button, Icon, toneInk } from "@intentic/extension-ui";
import { computed, ref } from "vue";
import { holds, type MachinePart, matches, type StackPart } from "../estate";
import { sandboxNote } from "../sandboxNote";
import RoomMeter from "./RoomMeter.vue";
import StackPlate from "./StackPlate.vue";

const { machine, openKey, query, agents, compact, recede } = defineProps<{
    machine: MachinePart;
    openKey: string | undefined;
    query: string;
    /** Stack keys an agent this board started is on. */
    agents: ReadonlySet<string>;
    compact?: boolean;
    /** Another computer holds the open stack: this one is context, faded until pointed at. */
    recede?: boolean;
}>();
const emit = defineEmits<{ open: [part: StackPart]; retry: []; devices: [] }>();

const showResting = ref(false);
const resting = computed(() => machine.resting);
// A stopped stack the reader opened or searched for shows whatever the fold says.
const restingShown = computed(() =>
    showResting.value ? resting.value : resting.value.filter((part) => part.key === openKey || (query.trim() !== `` && matches(part, machine.name, query))),
);
const restingNames = computed(() => resting.value.map((part) => part.name).join(`, `));
const sandboxes = computed(() => machine.sandboxes?.length ?? 0);
// Which sandboxes, named, on hover: a stack named like one (a repository's dev database) otherwise reads as it stopped.
const sandboxWords = computed(() => sandboxNote(machine.name, machine.sandboxes)?.description);
const dim = (part: StackPart): boolean => !matches(part, machine.name, query);
// This computer holds the open stack: the others on it are its neighbours.
const holdsOpen = computed(() => holds(machine, openKey));
const quiet = (part: StackPart): boolean => holdsOpen.value && part.key !== openKey;
</script>

<template>
    <section
        class="ui-card flex min-w-0 flex-col transition-opacity duration-150"
        :class="[compact ? `gap-1.5 p-2` : `gap-2.5`, recede ? `opacity-40 hover:opacity-100 focus-within:opacity-100` : ``]"
        :aria-label="machine.name"
    >
        <header class="flex min-w-0 items-center gap-2">
            <span class="size-1.5 shrink-0 rounded-full" :class="machine.reading ? `bg-line` : machine.reachable ? `bg-success` : `bg-warning`" aria-hidden="true" />
            <h2 class="min-w-0 truncate font-medium text-content" :class="compact ? `text-xs` : `text-sm`">{{ machine.name }}</h2>
            <span v-if="machine.source === `komodo` && !compact" class="shrink-0 text-2xs text-subtle">Komodo</span>
            <span class="flex-1" />
            <a
                v-if="machine.url && !compact"
                :href="machine.url"
                target="_blank"
                rel="noopener"
                class="shrink-0 text-2xs text-subtle hover:text-content"
                v-tooltip.top="`Open ${machine.name} in Komodo`"
            >
                <Icon name="external-link" />
            </a>
        </header>

        <div v-if="!machine.reachable && !machine.reading" class="flex min-w-0 items-start gap-2 text-2xs" :class="toneInk(`warning`)">
            <span class="min-w-0 flex-1 line-clamp-2" v-tooltip.top="machine.reason">{{ machine.reason ?? `Could not read its stacks` }}</span>
            <Button v-if="!compact && !machine.connection.startsWith(`unplaced:`)" label="Try again" size="small" tier="quiet" @click="emit(`retry`)" />
        </div>

        <div class="flex min-w-0 flex-col" :class="compact ? `gap-1` : `gap-1.5`">
            <StackPlate
                v-for="part in machine.stacks"
                :key="part.key"
                :part="part"
                :open="part.key === openKey"
                :dim="dim(part)"
                :quiet="quiet(part)"
                :agent="agents.has(part.key)"
                :compact="compact"
                @press="emit(`open`, part)"
            />
            <StackPlate
                v-for="part in restingShown"
                :key="part.key"
                :part="part"
                :open="part.key === openKey"
                :dim="dim(part)"
                :quiet="quiet(part)"
                :agent="agents.has(part.key)"
                :compact="compact"
                @press="emit(`open`, part)"
            />
            <button
                v-if="resting.length > restingShown.length || (showResting && resting.length > 0)"
                type="button"
                class="flex min-w-0 items-baseline gap-2 rounded-lg border border-dashed border-line text-left text-2xs text-subtle transition-colors hover:bg-content/5"
                :class="compact ? `px-2 py-1` : `px-2.5 py-1.5`"
                :aria-expanded="showResting"
                @click="showResting = !showResting"
            >
                <span class="shrink-0 text-muted">{{ showResting ? `Hide stopped` : `${resting.length} stopped` }}</span>
                <span v-if="!showResting && !compact" class="min-w-0 truncate">{{ restingNames }}</span>
            </button>
        </div>

        <template v-if="!compact">
            <div v-if="machine.server" class="flex flex-col gap-1">
                <RoomMeter label="Memory" :used="machine.server.memUsedBytes" :total="machine.server.memTotalBytes" :percent="machine.server.memPercent" />
                <RoomMeter label="Disk" :used="machine.server.diskUsedBytes" :total="machine.server.diskTotalBytes" :percent="machine.server.diskPercent" />
                <RoomMeter v-if="machine.server.cpuPercent !== undefined" label="CPU" :percent="machine.server.cpuPercent" />
            </div>
            <button
                v-if="sandboxes > 0"
                type="button"
                class="self-start text-2xs text-subtle hover:text-content hover:underline"
                v-tooltip.top="sandboxWords"
                @click="emit(`devices`)"
            >
                {{ sandboxes }} {{ sandboxes === 1 ? `sandbox` : `sandboxes` }} on Devices
            </button>
        </template>
    </section>
</template>
