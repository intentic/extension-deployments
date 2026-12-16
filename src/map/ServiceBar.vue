<!-- A stack's services as the segments of its plate's lower edge, one each, in their state's look (serviceLook.ts): a
     plate says "4 of 5 up, one down" before a word is read. A stack with nothing deployed draws one dashed outline. -->
<script setup lang="ts">
import type { DeployService, DeployState } from "../contract";
import { serviceState, statusWords } from "../estate";
import { SERVICE_LOOK } from "./serviceLook";

const { services, stack } = defineProps<{ services: readonly DeployService[]; stack: DeployState }>();

const tip = (service: DeployService): string => `${service.name} · ${statusWords(service.status) ?? SERVICE_LOOK[serviceState(service, stack)].word}`;
</script>

<template>
    <span class="flex h-1.5 min-w-0 gap-0.5" aria-hidden="true">
        <span v-if="services.length === 0" class="flex-1 rounded-sm border border-dashed border-line" />
        <span
            v-for="service in services"
            :key="service.name"
            class="min-w-1 flex-1 rounded-sm"
            :class="SERVICE_LOOK[serviceState(service, stack)].segment"
            v-tooltip.top="tip(service)"
        />
    </span>
</template>
