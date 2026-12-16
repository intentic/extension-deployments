<!-- HOW THE STACK IS DEFINED, as it is on the computer: its compose files, highlighted, with their `${VAR}` references
     unfilled; the names its `.env` sets, never a value; and, for a stack a repository declares, the secrets it reads,
     each marked granted, waiting on the owner, or changed since it last deployed. -->
<script setup lang="ts">
import { Await, Code, toneInk } from "@intentic/extension-ui";
import { computed } from "vue";
import type { DeployEnvironmentWire } from "../deploysWire";
import { type StackRef, useStackConfig } from "../useEstate";

const { at, environment, device } = defineProps<{
    at: StackRef;
    environment: DeployEnvironmentWire | undefined;
    /** On one of the owner's computers: its files can be read. */
    device: boolean;
}>();

const config = useStackConfig(
    () => at,
    () => device,
);

interface SecretChip {
    readonly name: string;
    readonly word: string;
    readonly ink: string;
}
const secrets = computed<SecretChip[]>(() =>
    (environment?.secrets ?? []).map((name) => {
        if (environment?.ungranted.includes(name) === true) {
            return { name, word: `not granted`, ink: toneInk(`warning`) };
        }
        if (environment?.secretsChanged.includes(name) === true) {
            return { name, word: `changed`, ink: toneInk(`info`) };
        }
        return { name, word: `granted`, ink: `text-subtle` };
    }),
);
const fileName = (path: string): string => path.split(/[\\/]/u).at(-1) ?? path;
</script>

<template>
    <div class="flex min-w-0 flex-col gap-4">
        <section v-if="secrets.length > 0" class="flex min-w-0 flex-col gap-1.5" aria-label="Secrets">
            <h3 class="text-xs font-medium text-content">Secrets it reads</h3>
            <div class="flex min-w-0 flex-wrap gap-1.5">
                <span v-for="secret in secrets" :key="secret.name" class="ui-chip inline-flex items-center gap-1.5">
                    <span class="font-mono text-content">{{ secret.name }}</span>
                    <span :class="secret.ink">{{ secret.word }}</span>
                </span>
            </div>
        </section>

        <Await v-if="device" :of="config" label="Reading its compose files">
            <template #default="{ data }">
                <p v-if="data.files.length === 0" class="text-xs text-muted">Compose no longer knows this stack's files on the computer.</p>
                <div v-for="file in data.files" :key="file.path" class="flex min-w-0 flex-col gap-1">
                    <Code :code="file.text" lang="yaml" :label="file.path" :scroll-lines="28" />
                    <p v-if="file.truncated" class="text-2xs text-subtle">The first part of {{ fileName(file.path) }}.</p>
                </div>
                <section v-for="env in data.env" :key="env.path" class="flex min-w-0 flex-col gap-1.5" aria-label="Environment">
                    <h3 class="text-xs font-medium text-content">
                        {{ env.names.length }} {{ env.names.length === 1 ? `name` : `names` }} set in
                        <span class="font-mono font-normal text-muted">{{ env.path }}</span>
                    </h3>
                    <div class="flex min-w-0 flex-wrap gap-1.5">
                        <span v-for="name in env.names" :key="name" class="ui-chip font-mono">{{ name }}</span>
                    </div>
                </section>
            </template>
        </Await>
        <p v-else class="text-xs text-muted">Komodo holds this stack's definition: open it there.</p>
    </div>
</template>
