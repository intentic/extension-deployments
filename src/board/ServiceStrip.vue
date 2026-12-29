<!-- WHAT A STACK OF SEVERAL IS MADE OF, as a line of small marks: the brand of what is known by one (Postgres, Redis,
     Cloudflare), else the glyph of what the service does. The names stood here in words until 2026-12-29 ("api, cloudflared,
     ingress, migrate, postg…"), which nobody can scan down a page; they are on the hover card, each with what it is. One
     in trouble leads, on a red ground. Past what fits, the rest is a number. -->
<script setup lang="ts">
import { BrandMark } from "@intentic/extension-ui";
import { computed } from "vue";
import type { DeployService } from "../contract";
import { inTrouble, serviceState, type StackPart } from "../estate";
import { serviceFace, servicesInOrder, serviceWords } from "../stackWords";

const { part } = defineProps<{ part: StackPart }>();

const SHOWN = 5;
const CARD_ROWS = 12;
const services = computed(() => servicesInOrder(part));
// One more in the place of the "+1" that would stand for it.
const shown = computed(() => (services.value.length <= SHOWN + 1 ? services.value : services.value.slice(0, SHOWN)));
const rest = computed(() => services.value.length - shown.value.length);
const broken = (service: DeployService): boolean => inTrouble(service, part.state);
const faint = (service: DeployService): boolean => [`done`, `stopped`].includes(serviceState(service, part.state));
const card = computed(() => ({
    title: `${services.value.length} services`,
    rows: services.value.slice(0, CARD_ROWS).map((service) => ({
        label: service.name,
        value: serviceWords(service, part.state),
        tone: broken(service) ? (`danger` as const) : undefined,
    })),
    note: services.value.length > CARD_ROWS ? `and ${services.value.length - CARD_ROWS} more` : undefined,
}));
</script>

<template>
    <span class="flex items-center gap-0.5" role="img" :aria-label="`Runs ${services.map((service) => service.name).join(`, `)}`" v-tooltip.top="card">
        <span
            v-for="service in shown"
            :key="service.name"
            class="flex rounded-md"
            :class="broken(service) ? `bg-danger/25` : faint(service) ? `opacity-40` : ``"
        >
            <BrandMark plain :size="22" :name="service.name" v-bind="serviceFace(service)" />
        </span>
        <span v-if="rest > 0" class="pl-0.5 text-2xs text-subtle">+{{ rest }}</span>
    </span>
</template>
