<!-- ONE STACK, OPEN, in the list's place beside the index. Its picture with its state on it, its name and where it
     runs, with the step it asks for; what stops it, in a tinted strip; a column of facts; its services with live figures;
     then what it is made of and what happened to it, a tab each: its log, the files in its containers, its definition, its
     history. Every press is held by presses.ts, so it stays busy, and its refusal stays said, across leaving and coming
     back. A new capability becomes a tab here, never something more on the list. -->
<script setup lang="ts">
import {
    AgentRunButton,
    type AgentRunAttempt,
    type ActionItem,
    appLink,
    Button,
    Code,
    ConfirmDialog,
    fixStanceLook,
    Icon,
    Notice,
    noticeOf,
    type NoticeModel,
    OverflowActions,
    Picker,
    type PickerOption,
    sandboxFaceOf,
    SegmentedControl,
    timeAgo,
    toneInk,
    useAgentRunPick,
} from "@intentic/extension-ui";
import { computed, ref, watch } from "vue";
import { type AgentPress, type DeployAction, type DeployAgent, type DeployOverviewResponse, type DeployResource, type DeployService, type StackServiceStats, deviceOf, FIX_JOB, isDeviceConnection } from "../contract";
import type { DeployEnvironmentWire, DeployRecordWire } from "../deploysWire";
import { promotionTargets, recordTime, shortCommit, triggersSummary } from "../environments";
import { type InspectorTab, type MachinePart, type StackPart } from "../estate";
import { folderLabel } from "../folder";
import { host } from "../host";
import { pressOf } from "../launchAgent";
import { imageLabel, imageWords } from "../images";
import { OUTCOME_LOOK, STATE_LOOK, stateInk } from "../stateVisual";
import { BY_WORDS, recordBy } from "../changes";
import { purposeOf } from "../stackWords";
import { useStackStats } from "../useEstate";
import StackFace from "../board/StackFace.vue";
import ConfigTab from "./ConfigTab.vue";
import FilesTab from "./FilesTab.vue";
import HistoryTab from "./HistoryTab.vue";
import LogsTab from "./LogsTab.vue";
import ServicesTable from "./ServicesTable.vue";

/** What the inspector's presses do; one that was refused says so at `error`, one that puts an agent on it at its card. */
export interface InspectorPresses {
    readonly act: (resource: DeployResource, action: DeployAction) => void;
    readonly fix: (resource: DeployResource, press: AgentPress, lines?: string) => void;
    readonly environment: (stack: string, press: AgentPress) => void;
    readonly deploy: (environment: DeployEnvironmentWire) => void;
    readonly rollback: (environment: DeployEnvironmentWire, to: string | undefined) => void;
    readonly promote: (environment: DeployEnvironmentWire, to: string) => void;
    readonly grant: (environment: DeployEnvironmentWire) => void;
    readonly revoke: (environment: DeployEnvironmentWire) => void;
    readonly link: (repo: string, stack: string) => void;
    readonly shell: (service: DeployService) => void;
}

const { part, machine, board, environments, tab, service, busy, error, canGrant, agents, presses } = defineProps<{
    part: StackPart;
    machine: MachinePart;
    board: DeployOverviewResponse | undefined;
    environments: readonly DeployEnvironmentWire[];
    tab: InspectorTab;
    service: string | undefined;
    busy: boolean;
    error: string | undefined;
    canGrant: boolean;
    /** The latest agent of each kind this board put on it. */
    agents: readonly DeployAgent[];
    presses: InspectorPresses;
}>();
const emit = defineEmits<{ tab: [tab: InspectorTab]; service: [name: string | undefined]}>();

const api = host();
const device = computed(() => isDeviceConnection(part.connection));
const environment = computed(() => part.environment);
const look = computed(() => STATE_LOOK[part.state]);
// What the raw routes (logs, act, fix) address: the stack as the computer lists it, or as its name where it lists none.
const resource = computed<DeployResource>(
    () =>
        part.resource ?? {
            kind: `stack`,
            id: part.name,
            name: part.name,
            state: part.state,
            updateAvailable: false,
            services: [],
            url: ``,
        },
);
const stateWord = computed(() => {
    const going = environment.value?.active;
    if (going !== undefined) {
        return going.outcome === `queued` ? `queued` : `deploying`;
    }
    return look.value.label;
});

// ---- presses ------------------------------------------------------------------------------------------------------

// An earlier fix that ended, for the run button to carry on or start over from.
const attempt = computed<AgentRunAttempt | undefined>(() => {
    const earlier = agents.find((agent) => agent.kind === `fix`);
    return earlier === undefined ? undefined : { summary: earlier.label, continuable: earlier.stance === `ended` };
});
const picker = useAgentRunPick(
    () => api.models,
    FIX_JOB,
    () => attempt.value,
);
const ungranted = computed(() => environment.value?.ungranted ?? []);
const blocked = computed(() => part.owner !== undefined);
// The sandbox that deployed it, by the name this reader knows it by.
const owner = computed(() => sandboxFaceOf(part.owner?.url)?.name);
const grantable = computed(
    () => ungranted.value.length > 0 && canGrant && !blocked.value && environment.value?.deviceId !== undefined,
);
const secretsWord = (count: number): string => `${count} ${count === 1 ? `secret` : `secrets`}`;

// A raw stack's two verbs: bring it up to date (or redeploy it), and bring it back (or bounce it).
const primary = computed<{ action: DeployAction; label: string } | undefined>(() => {
    if (environment.value !== undefined || part.resource === undefined || part.state === `deploying`) {
        return undefined;
    }
    return part.resource.updateAvailable ? { action: `pull`, label: `Update` } : { action: `deploy`, label: `Redeploy` };
});
const secondary = computed<{ action: DeployAction; label: string } | undefined>(() => {
    if (part.resource === undefined || environment.value !== undefined) {
        return undefined;
    }
    if (part.state === `running` || part.state === `unhealthy`) {
        return { action: `restart`, label: `Restart` };
    }
    return part.state === `stopped` ? { action: `start`, label: `Start` } : undefined;
});

type Pending =
    | { kind: `rollback`; to: DeployRecordWire | undefined }
    | { kind: `promote`; to: DeployEnvironmentWire }
    | { kind: `grant` }
    | { kind: `revoke` }
    | { kind: `stop` };
const pending = ref<Pending | undefined>(undefined);
const siblings = computed(() => (environment.value === undefined ? [] : promotionTargets(environment.value, environments)));
const where = (target: DeployEnvironmentWire): string => target.deviceId ?? target.device;

const actions = computed<ActionItem[]>(() => {
    const items: ActionItem[] = [];
    const env = environment.value;
    if (env !== undefined && env.current !== undefined && !blocked.value) {
        items.push({ id: `rollback`, label: `Roll back to the deploy before`, icon: `undo`, run: () => (pending.value = { kind: `rollback`, to: undefined }) });
        for (const sibling of siblings.value) {
            items.push({ id: `promote:${sibling.stack}`, label: `Promote to ${sibling.stack}`, icon: `arrow-up-right`, run: () => (pending.value = { kind: `promote`, to: sibling }) });
        }
    }
    if (env !== undefined && canGrant && env.deviceId !== undefined && ungranted.value.length < env.secrets.length) {
        items.push({ id: `revoke`, label: `Revoke its secrets`, icon: `key`, run: () => (pending.value = { kind: `revoke` }) });
    }
    if (device.value && env === undefined && part.resource !== undefined) {
        // A menu row holds no caret, so it runs on what the button beside the menu says, and its caret points both.
        const { label } = picker.model.value;
        items.push({ id: `env`, label: `Set up its .env with the agent`, note: label, icon: `key`, run: () => presses.environment(part.name, { ...pressOf(picker), mode: undefined }) });
    }
    if (part.resource !== undefined && env === undefined && part.state !== `stopped`) {
        items.push({ id: `stop`, label: `Stop`, icon: `stop`, danger: true, run: () => (pending.value = { kind: `stop` }) });
    }
    return items;
});

const question = computed(() => {
    const next = pending.value;
    const env = environment.value;
    if (next === undefined) {
        return undefined;
    }
    if (next.kind === `stop`) {
        return { header: `Stop ${part.name}?`, description: `It stays down until someone starts it again.`, confirm: `Stop`, icon: `stop` as const };
    }
    if (env === undefined) {
        return undefined;
    }
    if (next.kind === `grant`) {
        return {
            header: `Grant ${env.stack} ${secretsWord(ungranted.value.length)}?`,
            description: `${env.repo}'s ${env.stack}, on ${where(env)}, will receive ${ungranted.value.join(`, `)} at each deploy, filled into its .env there by this sandbox. Nothing else, and nowhere else.`,
            confirm: `Grant`,
            icon: `key` as const,
        };
    }
    if (next.kind === `revoke`) {
        const granted = env.secrets.filter((name) => !ungranted.value.includes(name));
        return {
            header: `Stop ${env.stack} receiving its secrets?`,
            description: `${env.repo}'s ${env.stack}, on ${where(env)}, no longer receives ${granted.join(`, `)}: its next deploy is refused until they are granted again. What runs there now keeps its .env.`,
            confirm: `Revoke`,
            icon: `key` as const,
        };
    }
    if (next.kind === `promote`) {
        return {
            header: `Promote to ${next.to.stack}?`,
            description: `${next.to.stack} on ${where(next.to)} is deployed at what ${env.stack} runs now: ${env.current === undefined ? `its commit` : shortCommit(env.current.commit)}, with the same images by digest.`,
            confirm: `Promote`,
            icon: `arrow-up-right` as const,
        };
    }
    return {
        header: `Roll ${env.stack} back?`,
        description:
            next.to === undefined
                ? `It is deployed again at its successful deploy before the current one, with the images that deploy ran.`
                : `It is deployed again at ${shortCommit(next.to.commit)} (${next.to.id}), with the images that deploy ran.`,
        confirm: `Roll back`,
        icon: `undo` as const,
    };
});
const confirm = (): void => {
    const next = pending.value;
    const env = environment.value;
    pending.value = undefined;
    if (next?.kind === `stop` && part.resource !== undefined) {
        presses.act(part.resource, `stop`);
    } else if (env !== undefined && next?.kind === `grant`) {
        presses.grant(env);
    } else if (env !== undefined && next?.kind === `revoke`) {
        presses.revoke(env);
    } else if (env !== undefined && next?.kind === `promote`) {
        presses.promote(env, next.to.stack);
    } else if (env !== undefined && next?.kind === `rollback`) {
        presses.rollback(env, next.to?.id);
    }
};

// ---- what stops it, what it should know --------------------------------------------------------------------------

const latestTrouble = computed<DeployRecordWire | undefined>(() => {
    const env = environment.value;
    const latest = env?.latest;
    if (env === undefined || latest === undefined || latest.id === env.current?.id || latest.id === env.active?.id) {
        return undefined;
    }
    return latest.outcome === `failed` || latest.outcome === `rolled-back` || latest.outcome === `refused` ? latest : undefined;
});
// Something to fix: it is broken, or it still runs the old commit because the last deploy did not go through.
const failing = computed(() => part.tone === `danger` || latestTrouble.value !== undefined);
const notices = computed<NoticeModel[]>(() => {
    const list: NoticeModel[] = [];
    if (error !== undefined) {
        list.push(noticeOf(error));
    }
    if (!machine.reachable && !machine.reading) {
        list.push({ tone: `warning`, title: `Can't read ${machine.name} right now`, detail: machine.reason ?? `What shows here is the last read.` });
    }
    const env = environment.value;
    if (blocked.value) {
        list.push({
            tone: `danger`,
            title: `${owner.value ?? `Another sandbox`} deployed ${part.name} on ${machine.name}`,
            detail: `Only that sandbox can drive it there.${env === undefined ? `` : ` Rename the stack in the manifest, or remove it from the other sandbox first.`}`,
        });
    }
    const trouble = latestTrouble.value;
    if (trouble !== undefined) {
        const word = OUTCOME_LOOK[trouble.outcome].label;
        list.push({
            tone: trouble.outcome === `failed` ? `danger` : `warning`,
            title: `The last deploy (${shortCommit(trouble.commit)}) ${word === `refused` ? `was refused` : word}`,
            ...(trouble.error === undefined ? {} : { detail: trouble.error }),
        });
    }
    for (const problem of env?.problems ?? []) {
        list.push({ tone: `warning`, title: problem });
    }
    if (env !== undefined && ungranted.value.length > 0) {
        list.push({
            tone: `warning`,
            title: `Reads ${secretsWord(ungranted.value.length)} not granted yet: ${ungranted.value.join(`, `)}`,
            detail: canGrant ? `A deploy is refused until they are.` : `A deploy is refused until the owner grants them.`,
        });
    }
    if (env !== undefined && env.secretsChanged.length > 0) {
        list.push({
            tone: `info`,
            title: `${env.secretsChanged.join(`, `)} changed since it last deployed`,
            detail: `What runs still has the old ${env.secretsChanged.length === 1 ? `value` : `values`}.`,
            ...(blocked.value || ungranted.value.length > 0 ? {} : { action: { label: `Deploy`, run: () => presses.deploy(env) } }),
        });
    }
    return list;
});

// ---- facts --------------------------------------------------------------------------------------------------------

const current = computed(() => environment.value?.current);
const ranAt = computed(() => (current.value === undefined ? undefined : recordTime(current.value)));
const linkedRepo = computed(() => board?.repos.find((repo) => repo.linkedStack === part.name)?.repo);
const repoOptions = computed<PickerOption[]>(() =>
    (board?.repos ?? []).filter((repo) => api.workspace.inProject(repo.repo)).map((repo) => ({ value: repo.repo, label: repo.repo, mono: true })),
);
// What it is, in its manifest's words, or its product's; a count of the services listed right under it says nothing here.
const purpose = computed(() => (environment.value?.description === undefined && part.services.length > 1 ? undefined : purposeOf(part)));
const image = computed(() => (part.resource?.image === undefined || part.services.length > 1 ? undefined : part.resource.image));

// ---- services, figures and shells ---------------------------------------------------------------------------------

const statsRead = useStackStats(() =>
    device.value && (part.state === `running` || part.state === `unhealthy` || part.state === `deploying`) ? { connection: part.connection, stack: part.name } : undefined,
);
const statsBy = computed(() => new Map((statsRead.stats.value?.services ?? []).map((sample) => [sample.service, sample] as const)));
// The last few minutes of CPU per service, kept while the inspector stays on this stack.
const SAMPLES = 24;
const cpu = ref(new Map<string, number[]>());
watch(
    () => part.key,
    () => (cpu.value = new Map()),
);
watch(
    () => statsRead.stats.value?.at,
    () => {
        const next = new Map(cpu.value);
        for (const sample of statsRead.stats.value?.services ?? ([] as StackServiceStats[])) {
            next.set(sample.service, [...(next.get(sample.service) ?? []), sample.cpuPercent].slice(-SAMPLES));
        }
        cpu.value = next;
    },
);

const shellRefusal = computed(() => (device.value ? undefined : `Komodo's containers open in Komodo`));

// ---- tabs ---------------------------------------------------------------------------------------------------------

const tabs = computed(() =>
    (device.value ? ([`logs`, `files`, `config`, `history`] as const) : ([`logs`, `history`] as const)).map((value) => ({
        value,
        label: { logs: `Logs`, files: `Files`, config: `Config`, history: `History` }[value],
    })),
);
const shownTab = computed<InspectorTab>({
    get: () => (tabs.value.some((option) => option.value === tab) ? tab : `logs`),
    set: (next) => emit(`tab`, next),
});
// Whoever is on it now, and a fix that ended while it is still broken: an older one is over and done with.
const shownAgents = computed(() =>
    agents
        .filter((agent) => agent.ongoing || (agent.kind === `fix` && failing.value))
        .map((agent) => ({
            ...agent,
            look: fixStanceLook(agent.stance),
            link: appLink(api.href(api.links.agent(agent.conversationId)), () => api.chat.openAgent(agent.conversationId)),
        })),
);
</script>

<template>
    <article class="flex min-w-0 flex-col gap-4" :aria-label="part.name">
        <!-- Name, state and place; the step it asks for on the right. -->
        <header class="flex min-w-0 flex-wrap items-start gap-x-4 gap-y-2">
            <!-- A floor under the name, so on a narrow pane the actions wrap below it instead of squeezing it to a letter. -->
            <div class="flex min-w-60 flex-1 items-center gap-3">
                <StackFace :part="part" :size="40" ground="canvas" />
                <div class="flex min-w-0 flex-col gap-0.5">
                    <h2 class="min-w-0 truncate text-lg leading-tight font-semibold text-content" v-tooltip.overflow="part.name">{{ part.name }}</h2>
                    <p class="flex min-w-0 flex-wrap items-baseline gap-x-2 text-xs text-muted">
                        <span :class="stateInk(part.state)" class="inline-block first-letter:uppercase">{{ stateWord }}</span>
                        <span>on {{ machine.name }}</span>
                    </p>
                </div>
            </div>
            <div class="flex shrink-0 flex-wrap items-center gap-1.5">
                <Button
                    v-if="grantable"
                    :label="`Grant ${secretsWord(ungranted.length)}`"
                    size="small"
                    :tier="failing ? `boring` : `accent`"
                    :loading="busy"
                    :disabled="busy"
                    @click="pending = { kind: `grant` }"
                >
                    <template #icon><Icon name="key" /></template>
                </Button>
                <Button
                    v-else-if="environment"
                    label="Deploy"
                    size="small"
                    tier="boring"
                    :loading="busy"
                    :disabled="busy || blocked || ungranted.length > 0"
                    v-tooltip.top="`Deploys its repository's last commit`"
                    @click="presses.deploy(environment)"
                />
                <Button v-if="primary" :label="primary.label" size="small" tier="boring" :loading="busy" :disabled="busy || blocked" @click="presses.act(resource, primary.action)" />
                <Button v-if="secondary" :label="secondary.label" size="small" tier="boring" :disabled="busy || blocked" @click="presses.act(resource, secondary.action)" />
                <AgentRunButton
                    :label="failing ? `Ask the agent to fix` : `Ask the agent`"
                    icon="sparkles"
                    size="small"
                    :tier="failing ? `accent` : `quiet`"
                    :picker="picker"
                    :disabled="busy || blocked"
                    @run="presses.fix(resource, pressOf(picker))"
                />
                <OverflowActions v-if="actions.length > 0" :actions="actions" :header="part.name" />
            </div>
        </header>

        <div v-if="notices.length > 0" class="flex min-w-0 flex-col gap-2">
            <Notice v-for="notice in notices" :key="notice.title" :of="notice" />
            <Code v-if="latestTrouble?.outputTail" :code="latestTrouble.outputTail" lang="log" label="Deploy output" :scroll-lines="10" scroll-bottom tail />
        </div>

        <!-- Facts: a quiet label, a clear value. -->
        <dl class="flex min-w-0 flex-col gap-1.5 text-sm">
            <div v-if="purpose" class="flex min-w-0 items-baseline gap-3">
                <dt class="w-24 shrink-0 text-xs text-subtle">What it is</dt>
                <dd class="min-w-0 text-content" v-tooltip.top="environment?.description === purpose ? undefined : environment?.description">{{ purpose }}</dd>
            </div>
            <div v-if="current" class="flex min-w-0 items-baseline gap-3">
                <dt class="w-24 shrink-0 text-xs text-subtle">Deployed</dt>
                <dd class="flex min-w-0 flex-wrap items-baseline gap-x-2 text-content">
                    <span v-if="ranAt !== undefined">{{ timeAgo(ranAt, { days: true }) }}</span>
                    <span class="text-xs text-muted">{{ BY_WORDS[recordBy(current)] }}</span>
                    <span class="font-mono text-2xs text-subtle" v-tooltip.top="current.commit">{{ shortCommit(current.commit) }}</span>
                </dd>
            </div>
            <div v-if="environment" class="flex min-w-0 items-baseline gap-3">
                <dt class="w-24 shrink-0 text-xs text-subtle">Repository</dt>
                <dd class="min-w-0 truncate text-content">{{ environment.repo }}</dd>
            </div>
            <div v-if="environment" class="flex min-w-0 items-baseline gap-3">
                <dt class="w-24 shrink-0 text-xs text-subtle">Deploys</dt>
                <dd class="min-w-0 text-content">
                    {{ environment.mode === `build` ? `built there` : `pulls its images` }}, {{ triggersSummary(environment.triggers) }}
                </dd>
            </div>
            <div v-if="image" class="flex min-w-0 items-baseline gap-3">
                <dt class="w-24 shrink-0 text-xs text-subtle">Image</dt>
                <dd class="flex min-w-0 items-baseline gap-x-2 text-content" v-tooltip.top="image">
                    <span class="truncate">{{ imageWords(image) ?? imageLabel(image) }}</span>
                    <span v-if="imageWords(image) && imageWords(image) !== imageLabel(image)" class="truncate font-mono text-2xs text-subtle">{{ imageLabel(image) }}</span>
                </dd>
            </div>
            <div v-if="part.resource?.folder" class="flex min-w-0 items-baseline gap-3">
                <dt class="w-24 shrink-0 text-xs text-subtle">Folder</dt>
                <dd class="min-w-0 truncate font-mono text-xs text-content" v-tooltip.top="part.resource.folder">{{ folderLabel(part.resource.folder) }}</dd>
            </div>
            <div v-if="!environment && part.resource && repoOptions.length > 0" class="flex min-w-0 items-center gap-3">
                <dt class="w-24 shrink-0 text-xs text-subtle">Repository</dt>
                <dd class="min-w-0">
                    <Picker
                        :model-value="linkedRepo"
                        :options="repoOptions"
                        variant="ghost"
                        placeholder="Link the repository it runs"
                        aria-label="Repository"
                        @update:model-value="(repo) => repo !== undefined && presses.link(repo, part.name)"
                    />
                </dd>
            </div>
            <div v-for="agent in shownAgents" :key="agent.conversationId" class="flex min-w-0 items-center gap-3">
                <dt class="w-24 shrink-0 text-xs text-subtle">{{ agent.kind === `environment` ? `Its .env` : `Its fix` }}</dt>
                <dd class="flex min-w-0 flex-wrap items-center gap-2 text-content">
                    <a v-bind="agent.link" :title="agent.hint" class="ui-chip shrink-0 font-medium" :class="[agent.look.ink, agent.look.chip]">
                        <Icon :name="agent.look.icon" :spin="agent.look.spin" class="text-2xs" />
                        {{ agent.label }}
                    </a>
                    <span class="text-xs text-muted">started {{ timeAgo(agent.startedAt) }}</span>
                </dd>
            </div>
        </dl>

        <ServicesTable
            v-if="part.services.length > 0"
            :services="part.services"
            :stack="part.state"
            :picked="service"
            :stats="statsBy"
            :cpu="cpu"
            :shell="shellRefusal"
            @pick="(name) => emit(`service`, name)"
            @shell="(picked) => presses.shell(picked)"
        />
        <p v-else-if="part.resource === undefined" class="text-xs text-muted">{{ machine.name }} does not list this stack.</p>

        <section class="flex min-w-0 flex-col gap-3">
            <SegmentedControl v-model="shownTab" :options="tabs" variant="underline" aria-label="What to read" />
            <LogsTab
                v-if="shownTab === `logs`"
                :connection="part.connection"
                :resource="resource"
                :service="service"
                :busy="busy"
                :attempt="attempt"
                @ask="(lines, press) => presses.fix(resource, press, lines)"
            />
            <FilesTab
                v-else-if="shownTab === `files`"
                :at="{ connection: part.connection, stack: part.name }"
                :services="part.services"
                :service="service"
                @service="(name) => emit(`service`, name)"
            />
            <ConfigTab v-else-if="shownTab === `config`" :at="{ connection: part.connection, stack: part.name }" :environment="environment" :device="device" />
            <HistoryTab
                v-else
                :environment="environment"
                :stack="part.name"
                :operations="board?.operations ?? []"
                :alerts="board?.alerts ?? []"
                :busy="busy"
                @rollback="(record) => (pending = { kind: `rollback`, to: record })"
            />
        </section>

        <ConfirmDialog
            :open="question !== undefined"
            :header="question?.header ?? ``"
            :description="question?.description"
            :confirm-label="question?.confirm ?? ``"
            :confirm-icon="question?.icon"
            @cancel="pending = undefined"
            @confirm="confirm"
        />
    </article>
</template>
