<!-- WHICH OF THE PLACE'S STACKS ARE LISTED, over the list it narrows: everything, what needs somebody, what has a newer
     image, what is down. The part of the rail tile's number that led here stands on the one that holds it (badge.ts). One
     that would list nothing is left out, "Needs attention" aside: that nothing does is the answer most readers came for. -->
<script setup lang="ts">
import { type IconName, SegmentedControl } from "@intentic/extension-ui";
import type { ViewBadge } from "@intentic/extension-api";
import { computed } from "vue";
import { type Estate, type Filter, filtersAt, machinesAt, needsBadge, type Scope, updatesBadge } from "../estate";

const { estate, scope } = defineProps<{ estate: Estate; scope: Scope }>();
const filter = defineModel<Filter>({ required: true });

const chipOf = (badge: ViewBadge | undefined) =>
    badge === undefined || (badge.mark === undefined && (badge.count ?? 0) === 0)
        ? {}
        : {
              ...(badge.mark === undefined ? { badge: badge.count } : { mark: badge.mark as IconName }),
              ...(badge.tone === undefined || badge.tone === `neutral` ? {} : { tone: badge.tone }),
              title: badge.tooltip,
          };
const options = computed(() => {
    const has = filtersAt(machinesAt(estate, scope));
    return [
        { value: `all` as const, label: `All` },
        { value: `needs` as const, label: `Needs attention`, ...chipOf(needsBadge(estate, scope)) },
        ...(has.updates || filter.value === `updates` ? [{ value: `updates` as const, label: `Updates`, ...chipOf(updatesBadge(estate, scope)) }] : []),
        ...(has.stopped || filter.value === `stopped` ? [{ value: `stopped` as const, label: `Stopped` }] : []),
    ];
});
</script>

<template>
    <SegmentedControl v-model="filter" :options="options" aria-label="Which stacks" />
</template>
