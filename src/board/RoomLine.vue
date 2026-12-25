<!-- A computer's room over its stacks in a list of computers: what is free, a labelled figure beside a bar of it. Every
     part has a width of its own, so the same reading stands in the same place on every computer down the page. A phone
     keeps the figures and drops the bars. -->
<script setup lang="ts">
import { toneInk } from "@intentic/extension-ui";
import type { Room } from "../room";
import { freeFigure, roomFill, roomTip, roomTrack, roomWidth } from "./roomWords";

const { name, rooms } = defineProps<{ name: string; rooms: readonly Room[] }>();
</script>

<template>
    <span class="flex flex-wrap items-center justify-end gap-x-5 gap-y-1 text-2xs whitespace-nowrap tabular-nums text-subtle" v-tooltip.top="roomTip(name, rooms)">
        <!-- CPU leads: only some computers report it, and the two they all do keep the line's end. -->
        <span v-for="room in rooms" :key="room.key" class="inline-flex items-center gap-2" :class="room.key === `cpu` ? `order-first` : ``">
            {{ room.label }}
            <span class="hidden h-1 w-12 overflow-hidden rounded-full @md:block" :class="roomTrack(room)" aria-hidden="true">
                <span class="block h-full rounded-full" :class="roomFill(room)" :style="{ width: roomWidth(room) }" />
            </span>
            <span class="w-20" :class="room.tone === undefined ? `text-muted` : toneInk(room.tone)">{{ freeFigure(room) }} free</span>
        </span>
    </span>
</template>
