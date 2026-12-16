<!-- WHAT IS INSIDE A SERVICE'S CONTAINER, read-only: one folder at a time with what the running service changed against
     its image marked on it (`docker diff`), or only those changes; a file opens in place, highlighted. Read through the
     computer's agent (`stacks-inspect`); an agent too old for it says so here. -->
<script setup lang="ts">
import { Await, Button, Code, formatBytes, Icon, type IconName, Picker, type PickerOption, SegmentedControl, timeAgo, toneInk } from "@intentic/extension-ui";
import { computed, ref, watch } from "vue";
import type { ContainerEntry, DeployService } from "../contract";
import { type StackRef, useStackDiff, useStackFile, useStackFiles } from "../useEstate";
import { langOf } from "./langOf";

const { at, services, service } = defineProps<{ at: StackRef; services: readonly DeployService[]; service: string | undefined }>();
const emit = defineEmits<{ service: [name: string] }>();

// The service read: the one picked in the table, else the one in trouble (what changed inside the worker that died is
// the question a reader opens this with; a stopped container's files still read), else the first that runs.
const TROUBLE = new Set([`failing`, `down`]);
const chosen = computed(
    () =>
        services.find((each) => each.name === service) ??
        services.find((each) => each.state !== undefined && TROUBLE.has(each.state)) ??
        services.find((each) => each.state === `up` || each.state === undefined) ??
        services[0],
);
const serviceOptions = computed<PickerOption[]>(() => services.map((each) => ({ value: each.name, label: each.name, mono: true })));

const path = ref(`/`);
const file = ref<string | undefined>(undefined);
const only = ref<`all` | `changed`>(`all`);
watch(
    () => [at.connection, at.stack, chosen.value?.name],
    () => {
        path.value = `/`;
        file.value = undefined;
    },
);

const ref_ = () => ({ ...at, service: chosen.value?.name ?? ``, path: path.value });
const listing = useStackFiles(ref_, () => chosen.value !== undefined && only.value === `all` && file.value === undefined);
const reading = useStackFile(
    () => ({ ...at, service: chosen.value?.name ?? ``, path: file.value ?? `/` }),
    () => chosen.value !== undefined && file.value !== undefined,
);
const { loaded: diffLoaded, diff } = useStackDiff(() => ({ ...at, service: chosen.value?.name ?? `` }), () => chosen.value !== undefined);

const changes = computed(() => new Map((diff.value?.changes ?? []).map((change) => [change.path, change.kind])));
const changeCount = computed(() => diff.value?.changes.length ?? 0);
const views = computed(() => [
    { value: `all` as const, label: `All files` },
    { value: `changed` as const, label: `Changed`, ...(changeCount.value > 0 ? { badge: changeCount.value } : {}) },
]);

const join = (folder: string, name: string): string => `${folder.replace(/\/$/u, ``)}/${name}`;
const crumbs = computed(() => {
    const parts = path.value.split(`/`).filter((part) => part !== ``);
    return [{ label: `/`, path: `/` }, ...parts.map((part, index) => ({ label: part, path: `/${parts.slice(0, index + 1).join(`/`)}` }))];
});
const go = (target: string): void => {
    path.value = target;
    file.value = undefined;
};
const press = (entry: ContainerEntry): void => {
    const target = join(path.value, entry.name);
    if (entry.kind === `dir`) {
        go(target);
    } else if (entry.kind === `file`) {
        file.value = target;
    }
};

const ICON: Record<ContainerEntry[`kind`], IconName> = { dir: `folder`, file: `file`, link: `link`, other: `file` };
const MARK = { added: { tone: `success`, word: `added` }, changed: { tone: `warning`, word: `changed` }, deleted: { tone: `danger`, word: `deleted` } } as const;
// A folder holding a change is marked too, so the way to it reads from the root.
const markOf = (target: string) => {
    const own = changes.value.get(target);
    if (own !== undefined) {
        return MARK[own];
    }
    const inside = [...changes.value.keys()].some((changed) => changed.startsWith(`${target}/`));
    return inside ? MARK.changed : undefined;
};
const fileName = computed(() => file.value?.split(`/`).at(-1) ?? ``);
</script>

<template>
    <div class="flex min-w-0 flex-col gap-3">
        <div class="flex min-w-0 flex-wrap items-center gap-2">
            <Picker
                v-if="services.length > 1"
                :model-value="chosen?.name"
                :options="serviceOptions"
                variant="ghost"
                aria-label="Service"
                @update:model-value="(name) => name !== undefined && emit(`service`, name)"
            />
            <span v-else-if="chosen" class="font-mono text-xs text-content">{{ chosen.name }}</span>
            <SegmentedControl v-model="only" :options="views" size="xs" aria-label="Which files" />
        </div>

        <p v-if="chosen === undefined" class="text-xs text-muted">Nothing is deployed in this stack yet.</p>

        <!-- Only what the service changed against its image. -->
        <Await v-else-if="only === `changed`" :of="diffLoaded" label="Reading what changed">
            <template #default="{ data }">
                <p v-if="data.changes.length === 0" class="text-xs text-muted">{{ chosen.name }} has changed nothing against its image.</p>
                <ul v-else class="flex max-h-panel min-w-0 flex-col overflow-auto font-mono text-2xs">
                    <li v-for="change in data.changes" :key="change.path" class="flex min-w-0 items-center gap-2 py-0.5">
                        <span class="w-14 shrink-0" :class="toneInk(MARK[change.kind].tone)">{{ MARK[change.kind].word }}</span>
                        <button
                            v-if="change.kind !== `deleted`"
                            type="button"
                            class="min-w-0 truncate text-left text-content hover:underline"
                            @click="
                                only = `all`;
                                file = change.path;
                            "
                        >
                            {{ change.path }}
                        </button>
                        <span v-else class="min-w-0 truncate text-subtle line-through">{{ change.path }}</span>
                    </li>
                </ul>
                <p v-if="data.truncated" class="text-2xs text-subtle">The first {{ data.changes.length }} changes.</p>
            </template>
        </Await>

        <template v-else>
            <!-- Where we are, each step a way back up. -->
            <nav class="flex min-w-0 flex-wrap items-center gap-0.5 font-mono text-xs" aria-label="Folder">
                <template v-for="(crumb, index) in crumbs" :key="crumb.path">
                    <span v-if="index > 1" class="text-subtle">/</span>
                    <button type="button" class="rounded px-1 text-muted hover:bg-content/5 hover:text-content" @click="go(crumb.path)">{{ crumb.label }}</button>
                </template>
                <template v-if="file">
                    <span class="text-subtle">/</span>
                    <span class="px-1 text-content">{{ fileName }}</span>
                </template>
            </nav>

            <Await v-if="file" :of="reading" label="Reading the file">
                <template #default="{ data }">
                    <p v-if="data.binary" class="text-xs text-muted">A binary file, {{ formatBytes(data.size) }}.</p>
                    <Code v-else :code="data.text ?? ``" :lang="langOf(fileName)" :label="file" :scroll-lines="24" />
                    <p v-if="data.truncated" class="text-2xs text-subtle">The first part of {{ formatBytes(data.size) }}.</p>
                    <Button class="self-start" label="Back to the folder" size="small" tier="quiet" @click="file = undefined" />
                </template>
            </Await>

            <Await v-else :of="listing" label="Reading the folder">
                <template #default="{ data }">
                    <p v-if="data.entries.length === 0" class="text-xs text-muted">This folder is empty.</p>
                    <ul v-else class="flex max-h-panel min-w-0 flex-col overflow-auto">
                        <li v-for="entry in data.entries" :key="entry.name">
                            <button
                                type="button"
                                class="flex w-full min-w-0 items-center gap-2 rounded px-1.5 py-1 text-left text-xs disabled:cursor-default"
                                :class="entry.kind === `dir` || entry.kind === `file` ? `hover:bg-content/5` : ``"
                                :disabled="entry.kind !== `dir` && entry.kind !== `file`"
                                @click="press(entry)"
                            >
                                <Icon :name="ICON[entry.kind]" class="shrink-0 text-subtle" />
                                <span class="min-w-0 flex-1 truncate font-mono text-content">{{ entry.name }}<span v-if="entry.target" class="text-subtle"> → {{ entry.target }}</span></span>
                                <span v-if="markOf(join(path, entry.name))" class="shrink-0 text-2xs" :class="toneInk(markOf(join(path, entry.name))!.tone)">
                                    {{ markOf(join(path, entry.name))!.word }}
                                </span>
                                <span v-if="entry.kind === `file` && entry.size !== undefined" class="w-16 shrink-0 text-right text-2xs tabular-nums text-subtle">{{ formatBytes(entry.size) }}</span>
                                <span v-if="entry.modifiedAt !== undefined" class="w-20 shrink-0 whitespace-nowrap text-right text-2xs text-subtle">{{
                                    timeAgo(entry.modifiedAt, { days: true })
                                }}</span>
                            </button>
                        </li>
                    </ul>
                    <p v-if="data.truncated" class="text-2xs text-subtle">The first {{ data.entries.length }} entries, by name.</p>
                </template>
            </Await>
        </template>
    </div>
</template>
