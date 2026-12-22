<!-- WHAT HAPPENED TO THIS STACK, newest first: a declared stack's deploys (each with its outcome, who or what started it,
     how long it took, and a way back to it), else what this board pressed on it and when it went down and came back. -->
<script setup lang="ts">
import { Await, Button, formatDuration, formatTimestamp, Icon, SkeletonRows, timeAgo, toneInk } from "@intentic/extension-ui";
import { computed } from "vue";
import type { DeployAlert, DeployOperation } from "../contract";
import type { DeployEnvironmentWire, DeployRecordWire } from "../deploysWire";
import { recordOrigin, recordSeconds, recordTime, shortCommit } from "../environments";
import { OUTCOME_LOOK } from "../stateVisual";
import { BY_WORDS, recordBy } from "../changes";
import { useEnvironmentHistory } from "../useEnvironments";

const { environment, stack, operations, alerts, busy } = defineProps<{
    environment: DeployEnvironmentWire | undefined;
    stack: string;
    operations: readonly DeployOperation[];
    alerts: readonly DeployAlert[];
    busy: boolean;
}>();
const emit = defineEmits<{ rollback: [to: DeployRecordWire] }>();

const history = useEnvironmentHistory(
    () => ({ repo: environment?.repo ?? ``, stack }),
    () => environment !== undefined,
);
const secondsOf = (record: DeployRecordWire): string | undefined => {
    const seconds = recordSeconds(record);
    return seconds === undefined ? undefined : formatDuration(seconds);
};
const restorable = (record: DeployRecordWire): boolean =>
    record.outcome === `succeeded` && record.id !== environment?.current?.id && environment?.ownedElsewhere !== true;
const agentMade = (record: DeployRecordWire): boolean => recordBy(record) === `agent`;

// A stack nobody declares: the presses this board made and the moves its computer reported, merged by time.
interface Moment {
    readonly at: number;
    readonly tone: `success` | `danger` | `warning` | `neutral`;
    readonly icon: `check-circle` | `exclamation-circle` | `arrow-circle-up` | `play` | `undo`;
    readonly title: string;
    readonly detail: string | undefined;
}
const moments = computed<Moment[]>(() =>
    [
        ...operations
            .filter((operation) => operation.stack === stack)
            .map(
                (operation): Moment => ({
                    at: operation.startedAt,
                    tone: operation.error === undefined ? (operation.finishedAt === undefined ? `neutral` : `success`) : `danger`,
                    icon: operation.error === undefined ? `play` : `exclamation-circle`,
                    title: operation.action === `deploy` ? `Deployed${operation.commit === undefined ? `` : ` ${shortCommit(operation.commit)}`} from here` : `${operation.action} pressed here`,
                    detail: operation.error,
                }),
            ),
        ...alerts
            .filter((alert) => alert.resource === stack)
            .flatMap((alert): Moment[] => {
                const closed = alert.resolvedAt;
                return [
                    { at: alert.ts, tone: `danger`, icon: `exclamation-circle`, title: alert.to === `exited` ? `Went down` : `Went ${alert.to ?? `unhealthy`}`, detail: undefined },
                    ...(typeof closed === `number` ? [{ at: closed, tone: `success` as const, icon: `check-circle` as const, title: `Back up`, detail: undefined }] : []),
                ];
            }),
    ].toSorted((a, b) => b.at - a.at),
);
</script>

<template>
    <Await v-if="environment" :of="history" :imprint="`deployments.history:${environment.repo}:${stack}`" label="Reading its deploys">
        <template #fallback>
            <SkeletonRows :rows="3" lead description />
        </template>
        <template #default="{ data }">
            <p v-if="data.records.length === 0" class="text-xs text-muted">Not deployed from this sandbox yet.</p>
            <ul v-else class="flex min-w-0 flex-col divide-y divide-line-subtle">
                <li v-for="record in data.records" :key="record.id" class="flex min-w-0 flex-col gap-1 py-2 text-xs">
                    <div class="flex min-w-0 items-center gap-2">
                        <Icon
                            :name="OUTCOME_LOOK[record.outcome].icon"
                            :spin="OUTCOME_LOOK[record.outcome].spin"
                            class="shrink-0"
                            :class="toneInk(OUTCOME_LOOK[record.outcome].tone)"
                        />
                        <span class="shrink-0 font-mono text-content" v-tooltip.top="record.commit">{{ shortCommit(record.commit) }}</span>
                        <span class="shrink-0 text-muted">{{ OUTCOME_LOOK[record.outcome].label }}</span>
                        <Icon v-if="agentMade(record)" name="sparkles" class="shrink-0 text-primary-500" v-tooltip.top="BY_WORDS.agent" />
                        <span class="min-w-0 truncate text-subtle" v-tooltip.top="recordOrigin(record)">{{ recordOrigin(record) }}</span>
                        <span class="ml-auto flex shrink-0 items-center gap-2 text-subtle">
                            <span v-if="secondsOf(record)">{{ secondsOf(record) }}</span>
                            <span v-if="recordTime(record) !== undefined" v-tooltip.top="formatTimestamp(recordTime(record) ?? 0)">{{ timeAgo(recordTime(record) ?? 0, { days: true }) }}</span>
                            <a v-if="record.trigger.url" :href="record.trigger.url" target="_blank" rel="noopener" class="hover:text-content" v-tooltip.top="`What started it`">
                                <Icon name="external-link" />
                            </a>
                            <a v-if="record.forgeUrl" :href="record.forgeUrl" target="_blank" rel="noopener" class="hover:text-content" v-tooltip.top="`On the forge`">
                                <Icon name="arrow-up-right" />
                            </a>
                            <Button v-if="restorable(record)" label="Roll back to this" size="small" tier="quiet" :disabled="busy" @click="emit(`rollback`, record)" />
                        </span>
                    </div>
                    <p v-if="record.error" class="line-clamp-3 text-muted" v-tooltip.top="record.error">{{ record.error }}</p>
                </li>
            </ul>
        </template>
    </Await>
    <div v-else>
        <p v-if="moments.length === 0" class="text-xs text-muted">Nothing pressed here and no breakage seen since this sandbox started watching it.</p>
        <ul v-else class="flex min-w-0 flex-col divide-y divide-line-subtle">
            <li v-for="(moment, index) in moments" :key="index" class="flex min-w-0 items-center gap-2 py-2 text-xs">
                <Icon :name="moment.icon" class="shrink-0" :class="moment.tone === `neutral` ? `text-subtle` : toneInk(moment.tone)" />
                <span class="min-w-0 truncate text-content">{{ moment.title }}</span>
                <span v-if="moment.detail" class="min-w-0 truncate text-muted" v-tooltip.top="moment.detail">{{ moment.detail }}</span>
                <span class="ml-auto shrink-0 text-subtle" v-tooltip.top="formatTimestamp(moment.at)">{{ timeAgo(moment.at, { days: true }) }}</span>
            </li>
        </ul>
    </div>
</template>
