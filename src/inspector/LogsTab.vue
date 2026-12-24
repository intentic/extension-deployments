<!-- The stack's log, every service in one stream, followed while the tab is open: the service picked in the table above
     narrows it, an error reads in its ink, and lines are picked by pressing them (shift for a run) to hand to an agent. -->
<script setup lang="ts">
import { AgentRunButton, type AgentRunAttempt, Await, Button, useAgentRunPick } from "@intentic/extension-ui";
import { computed, nextTick, ref, useTemplateRef, watch } from "vue";
import { type AgentPress, type DeployLogsResponse, type DeployResource, FIX_JOB } from "../contract";
import { host } from "../host";
import { pressOf } from "../launchAgent";
import { useResourceLogs } from "../useEstate";
import { linesOf, logLines, pickedText, pickLines } from "./logLines";

const { connection, resource, service, busy, attempt } = defineProps<{
    connection: string;
    resource: DeployResource;
    service: string | undefined;
    busy: boolean;
    /** An earlier fix that ended, for the button to carry on or start over from. */
    attempt: AgentRunAttempt | undefined;
}>();
const emit = defineEmits<{ ask: [lines: string, press: AgentPress] }>();

const logs = useResourceLogs(
    () => connection,
    () => resource,
);
const textOf = (log: DeployLogsResponse): string => [log.stdout, log.stderr].filter((part) => part.trim() !== ``).join(`\n`);
const all = computed(() => (logs.value.state === `ready` ? logLines(textOf(logs.value.data)) : []));

const picked = ref<Set<number>>(new Set());
const anchor = ref<number | undefined>(undefined);
const press = (index: number, event: MouseEvent): void => {
    picked.value = pickLines(picked.value, index, anchor.value, event.shiftKey);
    anchor.value = index;
};
const clear = (): void => {
    picked.value = new Set();
    anchor.value = undefined;
};
// Another stack, another log: what was picked meant nothing there.
watch(
    () => resource.id,
    () => clear(),
);

const picker = useAgentRunPick(
    () => host().models,
    FIX_JOB,
    () => attempt,
);
const ask = (): void => {
    emit(`ask`, pickedText(all.value, picked.value), pressOf(picker));
    clear();
};

// Follows the tail like a terminal, until the reader scrolls up to read; back at the bottom, it follows again.
const scroller = useTemplateRef<HTMLElement>(`scroller`);
const following = ref(true);
const onScroll = (): void => {
    const element = scroller.value;
    if (element !== null) {
        following.value = element.scrollHeight - element.scrollTop - element.clientHeight < 24;
    }
};
const follow = async (): Promise<void> => {
    await nextTick();
    const element = scroller.value;
    if (element !== null && following.value) {
        element.scrollTop = element.scrollHeight;
    }
};
const count = computed(() => picked.value.size);
// Each new read of the tail scrolls to it, while the reader is following.
watch(
    () => all.value.length,
    () => void follow(),
    { flush: `post` },
);
</script>

<template>
    <Await :of="logs" :imprint="`deployments.logs:${connection}:${resource.id}`" label="Reading the log">
        <template #fallback>
            <div class="flex flex-col gap-1.5 rounded-md bg-content/5 px-3 py-2.5" role="status" aria-busy="true" aria-label="Reading the log">
                <span v-for="width in [`w-11/12`, `w-3/5`, `w-3/4`, `w-2/5`, `w-5/6`]" :key="width" class="skeleton h-2.5" :class="width" />
            </div>
        </template>
        <template #default>
            <div class="flex min-w-0 flex-col gap-2">
                <p v-if="all.length === 0" class="text-xs text-muted">No log output yet.</p>
                <div
                    v-else
                    ref="scroller"
                    class="max-h-panel min-w-0 overflow-auto rounded-md bg-content/5 py-1.5 font-mono text-2xs leading-5"
                    @scroll="onScroll"
                >
                    <button
                        v-for="line in linesOf(all, service)"
                        :key="line.index"
                        type="button"
                        class="flex w-full min-w-0 gap-3 px-3 text-left"
                        :class="picked.has(line.index) ? `bg-primary-500/15` : `hover:bg-content/5`"
                        :aria-pressed="picked.has(line.index)"
                        @click="(event) => press(line.index, event)"
                    >
                        <span v-if="service === undefined && line.service" class="w-20 shrink-0 truncate text-info">{{ line.service }}</span>
                        <span class="min-w-0 flex-1 whitespace-pre-wrap wrap-anywhere" :class="line.error ? `text-danger` : `text-content`">{{ line.text }}</span>
                    </button>
                </div>
                <div v-if="count > 0" class="flex min-w-0 flex-wrap items-center gap-2">
                    <span class="text-xs text-muted">{{ count }} {{ count === 1 ? `line` : `lines` }} picked</span>
                    <Button label="Clear" size="small" tier="quiet" @click="clear" />
                    <span class="flex-1" />
                    <AgentRunButton
                        label="Ask the agent about them"
                        icon="sparkles"
                        size="small"
                        tier="boring"
                        :picker="picker"
                        :loading="busy"
                        :disabled="busy"
                        @run="ask"
                    />
                </div>
            </div>
        </template>
    </Await>
</template>
