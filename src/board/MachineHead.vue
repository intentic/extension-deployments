<!-- ONE COMPUTER'S PAGE, HEADED: its OS with how it stands on the corner, its name with the chip that led here (badge.ts),
     the ways on from it, then the room it has left as figures to read from across the desk, each over a bar of it, in
     columns as wide as the list under them. How many run, need somebody or are stopped is the list's to show, right under
     it. The figures stand under their names since 2026-12-29: on one line with them, "12 GB free of 30 GB" ran over "Disk". -->
<script setup lang="ts">
import type { ViewBadge } from "@intentic/extension-api";
import { BrandMark, Icon, toneInk } from "@intentic/extension-ui";
import { computed } from "vue";
import type { MachinePart } from "../estate";
import { roomOf } from "../room";
import { sandboxNote } from "../sandboxNote";
import BadgeChip from "./BadgeChip.vue";
import { machineGlyph, machineMark } from "./marks";
import { freeFigure, roomFill, roomTrack, roomWidth, totalFigure } from "./roomWords";
import StateMark from "./StateMark.vue";

const { machine, badge } = defineProps<{ machine: MachinePart; badge: ViewBadge | undefined }>();
const emit = defineEmits<{ devices: [] }>();

const rooms = computed(() => roomOf(machine.server));
const sandboxes = computed(() => machine.sandboxes?.length ?? 0);
</script>

<template>
    <header class="flex min-w-0 flex-col gap-5">
        <div class="flex min-w-0 items-center gap-3">
            <span class="relative inline-flex shrink-0">
                <BrandMark :size="36" :name="machine.name" :icon="machineGlyph(machine)" />
                <StateMark :look="machineMark(machine)" ground="canvas" />
            </span>
            <div class="flex min-w-0 flex-col gap-0.5">
                <div class="flex min-w-0 items-center gap-2.5">
                    <h2 class="min-w-0 truncate text-lg leading-tight font-semibold text-content">{{ machine.name }}</h2>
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
        </div>
        <dl v-if="rooms.length > 0" class="grid min-w-0 gap-x-8 gap-y-4" :class="rooms.length > 2 ? `@md:grid-cols-3` : `@md:grid-cols-2`">
            <div v-for="room in rooms" :key="room.key" class="flex min-w-0 flex-col gap-1.5">
                <dt class="flex min-w-0 items-baseline justify-between gap-2 text-xs text-muted">
                    {{ room.label }}
                    <span v-if="totalFigure(room)" class="shrink-0 text-2xs tabular-nums text-subtle">of {{ totalFigure(room) }}</span>
                </dt>
                <dd class="truncate text-base font-medium tabular-nums" :class="room.tone === undefined ? `text-content` : toneInk(room.tone)">{{ freeFigure(room) }} free</dd>
                <span class="block h-1.5 overflow-hidden rounded-full" :class="roomTrack(room)" aria-hidden="true">
                    <span class="block h-full rounded-full" :class="roomFill(room)" :style="{ width: roomWidth(room) }" />
                </span>
            </div>
        </dl>
    </header>
</template>
