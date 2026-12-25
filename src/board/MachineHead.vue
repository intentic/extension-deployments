<!-- ONE COMPUTER'S PAGE, HEADED: its name, what stands on it in a line, then the room it has left as figures to read from
     across the desk, each over a bar of it, in columns as wide as the list under them. -->
<script setup lang="ts">
import { Icon, toneInk } from "@intentic/extension-ui";
import { computed } from "vue";
import type { MachinePart } from "../estate";
import { roomOf } from "../room";
import { sandboxNote } from "../sandboxNote";
import { freeFigure, roomFill, roomTrack, roomWidth, totalFigure } from "./roomWords";

const { machine } = defineProps<{ machine: MachinePart }>();
const emit = defineEmits<{ devices: [] }>();

const rooms = computed(() => roomOf(machine.server));
const running = computed(() => machine.stacks.filter((part) => part.state === `running` || part.state === `deploying`).length);
const troubled = computed(() => machine.stacks.filter((part) => part.tone !== undefined).length);
const sandboxes = computed(() => machine.sandboxes?.length ?? 0);
</script>

<template>
    <header class="flex min-w-0 flex-col gap-5">
        <div class="flex min-w-0 flex-col gap-0.5">
            <h2 class="min-w-0 truncate text-lg font-semibold text-content">{{ machine.name }}</h2>
            <p class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
                <span v-if="troubled > 0" :class="toneInk(machine.stacks.some((part) => part.tone === `danger`) ? `danger` : `warning`)">
                    {{ troubled }} {{ troubled === 1 ? `needs` : `need` }} attention
                </span>
                <span v-if="running > 0">{{ running }} running</span>
                <span v-if="machine.resting.length > 0">{{ machine.resting.length }} stopped</span>
                <button
                    v-if="sandboxes > 0"
                    type="button"
                    class="hover:text-content hover:underline"
                    v-tooltip.top="sandboxNote(machine.name, machine.sandboxes)"
                    @click="emit(`devices`)"
                >
                    {{ sandboxes }} {{ sandboxes === 1 ? `sandbox` : `sandboxes` }}
                </button>
                <a v-if="machine.url" :href="machine.url" target="_blank" rel="noopener" class="hover:text-content">Komodo <Icon name="external-link" /></a>
            </p>
        </div>
        <dl v-if="rooms.length > 0" class="grid min-w-0 gap-x-8 gap-y-4" :class="rooms.length > 2 ? `@md:grid-cols-3` : `@md:grid-cols-2`">
            <div v-for="room in rooms" :key="room.key" class="flex min-w-0 flex-col gap-2">
                <div class="flex min-w-0 items-baseline justify-between gap-3">
                    <dt class="text-xs text-muted">{{ room.label }}</dt>
                    <dd class="flex min-w-0 items-baseline gap-1.5 text-xs whitespace-nowrap tabular-nums text-subtle">
                        <span class="text-base font-medium" :class="room.tone === undefined ? `text-content` : toneInk(room.tone)">{{ freeFigure(room) }}</span>
                        <span>{{ totalFigure(room) === undefined ? `free` : `free of ${totalFigure(room)}` }}</span>
                    </dd>
                </div>
                <span class="block h-1.5 overflow-hidden rounded-full" :class="roomTrack(room)" aria-hidden="true">
                    <span class="block h-full rounded-full" :class="roomFill(room)" :style="{ width: roomWidth(room) }" />
                </span>
            </div>
        </dl>
    </header>
</template>
