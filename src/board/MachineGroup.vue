<!-- ONE COMPUTER (or one of a Komodo's servers): its name over its stacks, worst first, with the room it has left and the
     way to its sandboxes at the end of that line. Why it cannot be read, or what an alert says of it, leads the rows. The
     stacks stopped on purpose fold into the last one, which names them. -->
<script setup lang="ts">
import { Button, formatPercent, Icon, Row, RowGroup, RowNote } from "@intentic/extension-ui";
import { computed, ref } from "vue";
import type { MachineNeed, MachineView, StackPart } from "../estate";
import { sandboxNote } from "../sandboxNote";
import RoomMeter from "./RoomMeter.vue";
import StackRow from "./StackRow.vue";

const { view, agents } = defineProps<{
    view: MachineView;
    /** Stack keys an agent this board started is on. */
    agents: ReadonlySet<string>;
}>();
const emit = defineEmits<{ open: [part: StackPart]; retry: []; devices: [] }>();

const machine = computed(() => view.machine);
const showResting = ref(false);
const restingNames = computed(() => view.resting.map((part) => part.name).join(`, `));
const sandboxes = computed(() => machine.value.sandboxes?.length ?? 0);
// Which sandboxes, named, on hover: a stack named like one (a repository's dev database) otherwise reads as it stopped.
const sandboxWords = computed(() => sandboxNote(machine.value.name, machine.value.sandboxes)?.description);

const listed = computed(() => view.stacks.length + view.resting.length);
const notes = computed(() => machine.value.needs.filter((need): need is Exclude<MachineNeed, { kind: `disk` }> => need.kind !== `disk`));
// The meter says a full disk; with no stack to list, that is what the rows would otherwise be missing.
const fullDisk = computed(() => (listed.value > 0 ? undefined : machine.value.needs.find((need) => need.kind === `disk`)));
// A frame for a computer the manifest names and this sandbox does not have: there is no board to read again.
const retryable = computed(() => !machine.value.connection.startsWith(`unplaced:`));
</script>

<template>
    <RowGroup class="@container min-w-0" :label="machine.name" :aria-label="machine.name">
        <!-- Whose server this is; a Komodo that never answered is listed by its own name, which says it already. -->
        <template v-if="machine.source === `komodo` && machine.key !== machine.connection" #info>
            <a
                v-if="machine.url"
                :href="machine.url"
                target="_blank"
                rel="noopener"
                class="text-2xs text-subtle hover:text-content"
                v-tooltip.top="`Open ${machine.name} in Komodo`"
            >
                Komodo <Icon name="external-link" />
            </a>
            <span v-else class="text-2xs text-subtle">Komodo</span>
        </template>
        <template #actions>
            <span class="flex flex-wrap items-center justify-end gap-x-5 gap-y-1">
                <template v-if="machine.server">
                    <RoomMeter v-if="machine.server.cpuPercent !== undefined" label="CPU" :percent="machine.server.cpuPercent" />
                    <RoomMeter label="Memory" :used="machine.server.memUsedBytes" :total="machine.server.memTotalBytes" :percent="machine.server.memPercent" />
                    <RoomMeter critical label="Disk" :used="machine.server.diskUsedBytes" :total="machine.server.diskTotalBytes" :percent="machine.server.diskPercent" />
                </template>
                <button v-if="sandboxes > 0" type="button" class="text-2xs text-subtle hover:text-content hover:underline" v-tooltip.top="sandboxWords" @click="emit(`devices`)">
                    {{ sandboxes }} {{ sandboxes === 1 ? `sandbox` : `sandboxes` }}
                </button>
            </span>
        </template>

        <RowNote v-for="note in notes" :key="note.words" icon="exclamation-circle" :tone="note.tone">
            <span class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                <span class="min-w-0 wrap-anywhere">{{ note.words }}</span>
                <Button v-if="note.kind === `unreachable` && retryable" label="Try again" size="small" tier="quiet" @click="emit(`retry`)" />
            </span>
        </RowNote>

        <StackRow v-for="part in view.stacks" :key="part.key" :part="part" :agent="agents.has(part.key)" @press="emit(`open`, part)" />

        <Row v-if="view.resting.length > 0" as="button" :aria-expanded="showResting" @click="showResting = !showResting">
            <template #lead="{ mark }">
                <span class="flex shrink-0 items-center justify-center" :style="{ width: `${mark}px` }" aria-hidden="true">
                    <Icon name="chevron-right" class="text-2xs text-subtle transition-transform" :class="showResting ? `rotate-90` : ``" />
                </span>
            </template>
            <template #title>
                <span class="flex min-w-0 items-baseline gap-2 font-normal text-muted">
                    <span class="shrink-0">{{ view.resting.length }} stopped</span>
                    <span v-if="!showResting" class="min-w-0 truncate text-2xs text-subtle">{{ restingNames }}</span>
                </span>
            </template>
        </Row>
        <template v-if="showResting">
            <StackRow v-for="part in view.resting" :key="part.key" :part="part" :agent="agents.has(part.key)" @press="emit(`open`, part)" />
        </template>

        <RowNote v-if="fullDisk?.kind === `disk`" icon="exclamation-circle" tone="danger">Its disk is {{ formatPercent(fullDisk.percent) }} full.</RowNote>
        <RowNote v-else-if="listed === 0 && notes.length === 0" variant="empty">{{ machine.reading ? `Reading its stacks` : `Nothing deployed here.` }}</RowNote>
    </RowGroup>
</template>
