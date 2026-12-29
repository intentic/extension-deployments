<!-- A computer's room over its stacks in a list of computers: what is free of what lasts, in words, toned once it runs
     short. A bar beside each figure, and the CPU of this second, stood here until 2026-12-29: at the width most people have
     the page they wrapped into a ragged second line, and said nothing the figure had not. They are on the computer's own
     page (MachineHead.vue); the hover card has every figure out of its total. On a phone only what runs short is said, which
     leaves it on the name's own line. -->
<script setup lang="ts">
import { toneInk } from "@intentic/extension-ui";
import { lasting, type Room } from "../room";
import { freeFigure, roomTip } from "./roomWords";

const { name, rooms } = defineProps<{ name: string; rooms: readonly Room[] }>();
</script>

<template>
    <span class="flex items-center gap-x-4 text-2xs whitespace-nowrap tabular-nums text-subtle" v-tooltip.top="roomTip(name, rooms)">
        <span v-for="room in lasting(rooms)" :key="room.key" :class="room.tone === undefined ? `hidden @md:inline` : ``">
            {{ room.label }} <span :class="room.tone === undefined ? `text-muted` : toneInk(room.tone)">{{ freeFigure(room) }} free</span>
        </span>
    </span>
</template>
