<!-- A computer's room at a glance, drawn as the model picker draws an account's allowance: a hairline for its memory over
     one for its disk, each as long as what is left. The share left is said only once it is running out: beside a badge that
     counts what needs somebody, a figure that asks for nothing is one more number to rule out. The hover card has them all,
     the CPU among them where a Komodo reports it. -->
<script setup lang="ts">
import { toneInk } from "@intentic/extension-ui";
import { computed } from "vue";
import { lasting, type Room, tightest } from "../room";
import { percentLeft, roomFill, roomTip, roomTrack, roomWidth } from "./roomWords";

const { name, rooms } = defineProps<{ name: string; rooms: readonly Room[] }>();

const bars = computed(() => lasting(rooms));
const least = computed(() => tightest(bars.value));
</script>

<template>
    <span v-if="least" class="inline-flex shrink-0 items-center gap-1.5 text-2xs font-normal tabular-nums text-subtle" v-tooltip.right="roomTip(name, rooms)">
        <span v-if="least.tone" :class="toneInk(least.tone)" aria-hidden="true">{{ percentLeft(least) }}</span>
        <span class="inline-flex w-6 shrink-0 flex-col gap-0.5" aria-hidden="true">
            <span v-for="room in bars" :key="room.key" class="block h-1 overflow-hidden rounded-full" :class="roomTrack(room)">
                <span class="block h-full rounded-full" :class="roomFill(room)" :style="{ width: roomWidth(room) }" />
            </span>
        </span>
        <span class="sr-only">{{ bars.map((room) => `${room.label} ${percentLeft(room)} free`).join(`, `) }}</span>
    </span>
</template>
