<!-- A STACK'S PICTURE, with how it stands on the corner: the logo of what it runs (stackWords.ts, stackFace), so "the
     Grafana" and "the Postgres" are found by eye; a plain stack for one nobody would know by a mark. A stack another
     sandbox deployed wears that sandbox's logo instead, since whose it is decides what can be done with it. -->
<script setup lang="ts">
import { BrandMark, SandboxMark } from "@intentic/extension-ui";
import { computed } from "vue";
import type { StackPart } from "../estate";
import { stackFace } from "../stackWords";
import { stackMark } from "./marks";
import StateMark from "./StateMark.vue";

const { part, size = 32, ground = `card` } = defineProps<{ part: StackPart; size?: number; ground?: `card` | `canvas` }>();

const face = computed(() => stackFace(part.services));
</script>

<template>
    <span class="relative inline-flex shrink-0">
        <SandboxMark v-if="part.owner" :url="part.owner.url" :size="size" />
        <BrandMark v-else :size="size" :name="part.name" :logo="face.logo" :icon="face.icon" :idle="part.state === `stopped`" />
        <StateMark :look="stackMark(part)" :ground="ground" />
    </span>
</template>
