<!-- THE STACK'S SERVICES, one line each: its state as a dot, what Docker says of it in words, its CPU over the last minutes
     as a line, the memory it takes, its published ports, and its shell. A line is a press: it picks the service the tabs
     below read (its log lines, its files). -->
<script setup lang="ts">
import { Button, formatBytes, Icon } from "@intentic/extension-ui";
import type { DeployService, DeployState, StackServiceStats } from "../contract";
import { serviceState, statusWords } from "../estate";
import { SERVICE_LOOK } from "../board/serviceLook";

const { services, stack, picked, stats, cpu, shell } = defineProps<{
    services: readonly DeployService[];
    stack: DeployState;
    picked: string | undefined;
    /** The latest sample per service, when the computer reports them. */
    stats: ReadonlyMap<string, StackServiceStats>;
    /** Recent CPU samples per service, oldest first. */
    cpu: ReadonlyMap<string, readonly number[]>;
    /** Why a shell cannot open here, or undefined where it can. */
    shell: string | undefined;
}>();
const emit = defineEmits<{ pick: [name: string | undefined]; shell: [service: DeployService] }>();

const W = 48;
const H = 12;
const points = (samples: readonly number[]): string => {
    const top = Math.max(5, ...samples);
    return samples.map((value, index) => `${((index / Math.max(1, samples.length - 1)) * W).toFixed(1)},${(H - 1 - (value / top) * (H - 2)).toFixed(1)}`).join(` `);
};
const portsOf = (service: DeployService): string | undefined => {
    const published = (service.ports ?? []).map((port) => port.replace(/^(?:0\.0\.0\.0|\[::\]|::):/u, `:`).replace(/\/tcp$/u, ``));
    const unique = [...new Set(published)];
    return unique.length === 0 ? undefined : unique.length === 1 ? unique[0] : `${unique[0]} +${unique.length - 1}`;
};
const running = (service: DeployService): boolean => {
    const state = serviceState(service, stack);
    return state === `up` || state === `starting` || state === `failing`;
};
</script>

<template>
    <!-- Held to a width: across a whole wide pane a figure is too far from the name it belongs to. -->
    <ul class="flex w-full max-w-4xl min-w-0 flex-col" aria-label="Services">
        <li v-for="service in services" :key="service.name" class="group/row">
            <!-- The row holds two controls side by side, never one inside the other: the service (picking it narrows the logs
                 and files to it) and its shell. -->
            <div
                class="flex min-w-0 items-center gap-2 rounded-md px-2 text-xs transition-colors @md:gap-3"
                :class="picked === service.name ? `bg-primary-500/10` : `hover:bg-content/5`"
            >
                <button
                    type="button"
                    class="flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left @md:gap-3"
                    :aria-pressed="picked === service.name"
                    @click="emit(`pick`, picked === service.name ? undefined : service.name)"
                >
                    <span class="size-2 shrink-0 rounded-full" :class="SERVICE_LOOK[serviceState(service, stack)].dot" aria-hidden="true" />
                    <span class="w-20 shrink-0 truncate font-medium text-content @md:w-32" v-tooltip.top="service.image">{{ service.name }}</span>
                    <span class="min-w-0 flex-1 truncate text-subtle">{{ statusWords(service.status) ?? SERVICE_LOOK[serviceState(service, stack)].word }}</span>
                </button>
                <svg v-if="(cpu.get(service.name)?.length ?? 0) > 1" :width="W" :height="H" class="hidden shrink-0 text-info @md:block" aria-hidden="true">
                    <polyline :points="points(cpu.get(service.name) ?? [])" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" />
                </svg>
                <span
                    v-if="stats.get(service.name)"
                    class="w-14 shrink-0 text-right tabular-nums text-subtle"
                    v-tooltip.top="`${stats.get(service.name)?.cpuPercent.toFixed(1)}% CPU`"
                >
                    {{ formatBytes(stats.get(service.name)?.memoryBytes) }}
                </span>
                <span v-if="portsOf(service)" class="hidden w-20 shrink-0 truncate font-mono text-2xs text-subtle @md:block" v-tooltip.top="(service.ports ?? []).join(`\n`)">
                    {{ portsOf(service) }}
                </span>
                <Button
                    v-if="running(service)"
                    size="small"
                    tier="quiet"
                    label="Shell"
                    class="shrink-0 md:opacity-0 md:group-hover/row:opacity-100 md:focus-visible:opacity-100"
                    :class="picked === service.name ? `md:opacity-100` : ``"
                    :disabled="shell !== undefined"
                    v-tooltip.top="shell"
                    @click.stop="emit(`shell`, service)"
                >
                    <template #icon><Icon name="terminal" /></template>
                </Button>
            </div>
        </li>
    </ul>
</template>
