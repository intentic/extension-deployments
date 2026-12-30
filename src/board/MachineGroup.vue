<!-- ONE COMPUTER (or one of a Komodo's servers) and its stacks, worst first. Among others its OS and its name head the list,
     with the chip its row of the index wears right by it (badge.ts) and the room it has left at the end of that line, and
     lead to the computer on its own; there MachineHead has the page's words and figures. Why it cannot be read, or what an alert
     says of it, leads the rows. The stacks stopped on purpose fold into the last one, which names them. -->
<script setup lang="ts">
import { BrandMark, Button, formatPercent, Icon, Row, RowGroup, RowNote, StatusBadge, ui } from "@intentic/extension-ui";
import { computed, ref } from "vue";
import { machineBadge, type MachineNeed, type MachineView, type StackPart } from "../estate";
import { roomOf } from "../room";
import { sandboxNote } from "../sandboxNote";
import BadgeChip from "./BadgeChip.vue";
import MachineHead from "./MachineHead.vue";
import { machineGlyph } from "./marks";
import RoomLine from "./RoomLine.vue";
import StackRow from "./StackRow.vue";

const { view, agents, alone, empty = `Nothing deployed here.` } = defineProps<{
    view: MachineView;
    /** Stack keys an agent this board started is on. */
    agents: ReadonlySet<string>;
    /** The page is this computer's. */
    alone?: boolean;
    /** What to say where no stack is listed, which a narrowed list words its own way. */
    empty?: string | undefined;
}>();
const emit = defineEmits<{ open: [part: StackPart]; retry: []; devices: []; show: [] }>();

const machine = computed(() => view.machine);
const badge = computed(() => machineBadge(view));
const showResting = ref(false);
const restingNames = computed(() => view.resting.map((part) => part.name).join(`, `));
const sandboxes = computed(() => machine.value.sandboxes?.length ?? 0);

const listed = computed(() => view.stacks.length + view.resting.length);
const notes = computed(() => machine.value.needs.filter((need): need is Exclude<MachineNeed, { kind: `disk` }> => need.kind !== `disk`));
// The figures over the rows say a full disk; with no stack to list, that is what the rows would otherwise be missing.
const fullDisk = computed(() => (listed.value > 0 || alone ? undefined : machine.value.needs.find((need) => need.kind === `disk`)));
// A frame for a computer the manifest names and this sandbox does not have: there is no board to read again.
const retryable = computed(() => !machine.value.connection.startsWith(`unplaced:`));
</script>

<template>
    <div class="@container flex min-w-0 flex-col gap-6">
        <MachineHead v-if="alone" :machine="machine" :badge="badge" @devices="emit(`devices`)" />
        <RowGroup class="min-w-0" :aria-label="machine.name">
            <template v-if="!alone" #label>
                <button type="button" class="inline-flex min-w-0 items-center gap-2 text-content hover:underline" @click="emit(`show`)">
                    <Icon :name="machineGlyph(machine)" class="shrink-0 text-sm text-muted" />
                    <span class="truncate">{{ machine.name }}</span>
                </button>
            </template>
            <template v-if="!alone" #info>
                <BadgeChip :badge="badge" />
                <button v-if="sandboxes > 0" type="button" :class="ui.textButton({ tone: `subtle`, size: `xs`, flush: true })" v-tooltip.top="sandboxNote(machine.name, machine.sandboxes)" @click="emit(`devices`)">
                    {{ sandboxes }} {{ sandboxes === 1 ? `sandbox` : `sandboxes` }}
                </button>
                <!-- Whose server this is; a Komodo that never answered is listed by its own name, which says it already. -->
                <template v-if="machine.source === `komodo` && machine.key !== machine.connection">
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
            </template>
            <template v-if="!alone && machine.server" #actions><RoomLine :name="machine.name" :rooms="roomOf(machine.server)" /></template>

            <RowNote v-for="note in notes" :key="note.words" icon="exclamation-circle" :tone="note.tone">
                <span class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                    <span class="min-w-0 wrap-anywhere">{{ note.words }}</span>
                    <StatusBadge v-if="note.kind === `alert` && note.isNew" :variant="note.tone" loud size="xs" label="New" />
                    <Button v-if="note.kind === `unreachable` && retryable" label="Try again" size="small" tier="quiet" @click="emit(`retry`)" />
                </span>
            </RowNote>

            <StackRow v-for="part in view.stacks" :key="part.key" :part="part" :agent="agents.has(part.key)" @press="emit(`open`, part)" />

            <Row v-if="view.resting.length > 0" as="button" lead="face" :aria-expanded="showResting" @click="showResting = !showResting">
                <template #lead="{ mark }"><BrandMark :size="mark" name="Stopped" icon="stop" idle /></template>
                <template #title>
                    <span class="text-muted">Stopped</span>
                </template>
                <template v-if="!showResting" #description>
                    <span class="block truncate text-subtle" v-tooltip.overflow="restingNames">{{ restingNames }}</span>
                </template>
                <template #chevron>
                    <Icon name="chevron-right" class="shrink-0 text-2xs text-subtle transition-transform" :class="showResting ? `rotate-90` : ``" />
                </template>
            </Row>
            <template v-if="showResting">
                <StackRow v-for="part in view.resting" :key="part.key" :part="part" :agent="agents.has(part.key)" @press="emit(`open`, part)" />
            </template>

            <RowNote v-if="fullDisk?.kind === `disk`" icon="exclamation-circle" tone="danger">Its disk is {{ formatPercent(fullDisk.percent) }} full.</RowNote>
            <RowNote v-else-if="listed === 0 && notes.length === 0" variant="empty">{{ machine.reading ? `Reading its stacks` : empty }}</RowNote>
        </RowGroup>
    </div>
</template>
