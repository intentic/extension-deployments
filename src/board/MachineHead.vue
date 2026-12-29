<!-- ONE COMPUTER'S PAGE, HEADED: its name with the chip that led here (badge.ts), the ways on from it, then the room it has
     left as figures to read from across the desk, each over a bar of it, in columns as wide as the list under them. How many
     run, need somebody or are stopped is the list's to show, right under it, and was said here too until 2026-12-29. -->
<script setup lang="ts">
import type { ViewBadge } from "@intentic/extension-api";
import { Icon, toneInk } from "@intentic/extension-ui";
import { computed } from "vue";
import type { MachinePart } from "../estate";
import { roomOf } from "../room";
import { sandboxNote } from "../sandboxNote";
import BadgeChip from "./BadgeChip.vue";
import { freeFigure, roomFill, roomTrack, roomWidth, totalFigure } from "./roomWords";

const { machine, badge } = defineProps<{ machine: MachinePart; badge: ViewBadge | undefined }>();
const emit = defineEmits<{ devices: [] }>();

const rooms = computed(() => roomOf(machine.server));
const sandboxes = computed(() => machine.sandboxes?.length ?? 0);
</script>

<template>
    <header class="flex min-w-0 flex-col gap-5">
        <div class="flex min-w-0 flex-col gap-0.5">
            <div class="flex min-w-0 items-center gap-2.5">
                <h2 class="min-w-0 truncate text-lg font-semibold text-content">{{ machine.name }}</h2>
                <BadgeChip :badge="badge" />
            </div>
            <p v-if="sandboxes > 0 || machine.url" class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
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
