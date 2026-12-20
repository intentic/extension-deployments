<script setup lang="ts">
import {
    Await,
    Button,
    Icon,
    Notice,
    noticeOf,
    type NoticeModel,
    PageAction,
    ProjectChip,
    SearchBar,
    SegmentedControl,
    SkeletonRows,
    SplitView,
    StatusTally,
    type AgentRunChoice,
    type TallyItem,
    timeAgo,
} from "@intentic/extension-ui";
import { computed, ref, watch } from "vue";
import { deployBadge, markDeploymentsSeen } from "./attention";
import { type DeployAction, type DeployResource, type DeployService, deviceConnection, deviceOf, isDeviceConnection } from "./contract";
import DeployDialog, { type DeployTarget } from "./DeployDialog.vue";
import type { DeployEnvironmentWire, StackRefWire } from "./deploysWire";
import { type BoardRead, estateOf, type InspectorTab, lensOf, matches, type StackPart, tabOf } from "./estate";
import HostStackDialog from "./HostStackDialog.vue";
import { host } from "./host";
import { incidents, topTier } from "./incidents";
import StackInspector, { type BoardAgent, type InspectorPresses } from "./inspector/StackInspector.vue";
import { environmentCard, fixCard, launchAgent } from "./launchAgent";
import ChangeTape from "./map/ChangeTape.vue";
import EstateMap from "./map/EstateMap.vue";
import PipelinesLens from "./map/PipelinesLens.vue";
import { isPressing, press, pressFailure } from "./presses";
import { laneKey, tapeOf, type TapeLane, type TapeWindow, WINDOW_MS, windowOf } from "./tape";
import { startEnvironment, startFix } from "./useDeploymentBoard";
import { useEnvironments } from "./useEnvironments";
import { actOn, deployRepo, linkRepo, useEstateBoards, useRecordsSince } from "./useEstate";

// THE ESTATE, DRAWN ONCE (estate.ts has the why, 2026-12-16). Reading order:
// 1. what needs you, as tinted strips over everything, each opening its stack
// 2. every computer as a frame of plates (the map), or every repository as a line of stages (the Pipelines lens)
// 3. what changed, as a tape under the map
// A plate opens its stack in the inspector beside the map, which folds to a rail; on a narrow pane the inspector takes
// the page. What is open, which service, which tab, which lens and how far back the tape reaches are all in the URL.
// The way back to every computer is said at the rail's head (in the inspector's on a narrow pane), and taken as well by
// Esc, by pressing the open plate again, and by the browser's Back.

const props = defineProps<{ connections?: readonly string[] }>();
const api = host();
const connections = computed<readonly string[]>(() => (props.connections === undefined || props.connections.length === 0 ? [`komodo`] : props.connections));

// ---- reads --------------------------------------------------------------------------------------------------------

const boards = useEstateBoards(connections);
const environments = useEnvironments(() => true);
const environmentList = computed<readonly DeployEnvironmentWire[]>(() => environments.overview.value?.environments ?? []);
const estate = computed(() =>
    estateOf({
        reads: boards.reads.value,
        environments: environmentList.value,
        manifestErrors: environments.overview.value?.manifestErrors ?? [],
        inProject: (repo) => api.workspace.inProject(repo),
    }),
);
const readOf = (connection: string): BoardRead | undefined => boards.reads.value.find((read) => read.connection === connection);

// ---- the URL ------------------------------------------------------------------------------------------------------

const query = computed(() => api.route.query());
const lens = computed({
    get: () => lensOf(query.value[`lens`]),
    set: (next) => api.route.setQuery({ lens: next === `machines` ? undefined : next }),
});
const openKey = computed(() => query.value[`open`]);
const tab = computed(() => tabOf(query.value[`tab`]));
const service = computed(() => query.value[`service`] || undefined);
const tapeWindow = computed<TapeWindow>({
    get: () => windowOf(query.value[`window`]),
    set: (next) => api.route.setQuery({ window: next === `24h` ? undefined : next }),
});
const openPart = (part: StackPart | undefined): void => {
    api.route.setQuery({ open: part?.key, service: undefined, tab: undefined, lens: undefined, repo: undefined, stack: undefined }, { push: true });
};
// A press on the map toggles: the open plate pressed again closes it.
const pressPart = (part: StackPart): void => openPart(part.key === openKey.value ? undefined : part);
const setTab = (next: InspectorTab): void => api.route.setQuery({ tab: next === `logs` ? undefined : next });
const setService = (next: string | undefined): void => api.route.setQuery({ service: next });

const opened = computed(() => estate.value.stacks.find((part) => part.key === openKey.value));
const openedMachine = computed(() => estate.value.machines.find((machine) => machine.key === opened.value?.machine));

// Esc closes the open stack, unless it was meant for something else: a field being typed in, a dialog or menu that took
// it first, anything outside this view that holds the focus. Read on the view's own document, which in a popped-out
// panel is not this module's.
const openFrame = ref<HTMLElement | null>(null);
const closeOnEscape = (event: KeyboardEvent): void => {
    const frame = openFrame.value;
    if (event.key !== `Escape` || event.defaultPrevented || frame === null || openKey.value === undefined) {
        return;
    }
    const target = event.target as HTMLElement | null;
    const page = frame.ownerDocument;
    const onPage = target === null || target === page.body || frame.contains(target);
    const typing = target?.closest?.(`input, textarea, select, [contenteditable]:not([contenteditable="false"])`) != null;
    if (!onPage || typing || page.querySelector(`[role="dialog"][aria-modal="true"]`) !== null) {
        return;
    }
    openPart(undefined);
};
watch(openFrame, (frame, _old, onCleanup) => {
    const page = frame?.ownerDocument;
    if (page !== undefined) {
        page.addEventListener(`keydown`, closeOnEscape);
        onCleanup(() => page.removeEventListener(`keydown`, closeOnEscape));
    }
});

// A link that names an environment (`?repo=&stack=`, what a forge's deployment links back to) opens it once it is read.
const linked = computed<StackRefWire | undefined>(() => {
    const repo = query.value[`repo`];
    const stack = query.value[`stack`];
    return repo === undefined || stack === undefined || repo === `` || stack === `` ? undefined : { repo, stack };
});
watch(
    [linked, () => estate.value.stacks],
    ([target, stacks]) => {
        const found = target === undefined ? undefined : stacks.find((part) => part.environment?.repo === target.repo && part.environment.stack === target.stack);
        if (found !== undefined) {
            openPart(found);
        }
    },
    { immediate: true },
);

// ---- seen ---------------------------------------------------------------------------------------------------------

// When the reader last looked, as the tape draws it: the oldest mark among the boards, read before this open moves it.
const lastLooked = ref<number | undefined>(undefined);
const marked = ref(false);
watch(
    () => boards.reads.value,
    (reads) => {
        if (marked.value || reads.length === 0 || reads.some((read) => read.board === undefined && read.failed === undefined)) {
            return;
        }
        marked.value = true;
        const seen = reads.flatMap((read) => (read.board?.seenAt === undefined ? [] : [read.board.seenAt]));
        lastLooked.value = seen.length === 0 ? undefined : Math.min(...seen);
        // Opening the estate is reading every connection on it.
        for (const read of reads) {
            void markDeploymentsSeen(read.connection);
        }
    },
    { immediate: true },
);

// ---- what needs you -----------------------------------------------------------------------------------------------

interface Need {
    readonly key: string;
    readonly notice: NoticeModel;
}
const needs = computed<Need[]>(() => {
    const all = boards.reads.value.flatMap((read) =>
        incidents(read.board?.alerts ?? []).map((incident) => ({ incident, connection: read.connection })),
    );
    const worst = new Set(topTier(all.map((entry) => entry.incident)));
    return all
        .filter((entry) => worst.has(entry.incident) && entry.incident.tone !== `info`)
        .map(({ incident, connection }) => {
            const part = estate.value.stacks.find((candidate) => candidate.connection === connection && candidate.name === incident.alert.resource);
            // What is wrong says when on its own ("worker exited 3 hours ago"); only a bare incident needs its moment.
            const detail = part === undefined || part.problems.length === 0 ? timeAgo(incident.alert.ts) : part.problems.join(`, `);
            return {
                key: `${connection}:${incident.alert.id}`,
                notice: {
                    tone: incident.tone,
                    title: incident.summary,
                    detail,
                    ...(part === undefined || part.key === openKey.value ? {} : { action: { label: `Open`, run: () => openPart(part) } }),
                },
            };
        });
});
const NEEDS_SHOWN = 3;
const allNeeds = ref(false);

const strips = computed<NoticeModel[]>(() => {
    const notices: NoticeModel[] = [];
    const loaded = boards.loaded.value;
    if (loaded.state === `ready` && loaded.refreshError !== undefined) {
        notices.push(noticeOf(loaded.refreshError));
    }
    if (environments.loaded.value.state === `failed`) {
        notices.push({
            tone: `warning`,
            title: `Can't read the stacks your repositories declare`,
            detail: environments.loaded.value.error,
            action: { label: `Try again`, run: () => void environments.refetch() },
        });
    }
    for (const error of estate.value.manifestErrors) {
        notices.push({ tone: `warning`, title: `${error.repo}: .intentic/stacks.json does not parse`, detail: error.error });
    }
    return notices;
});

// ---- the tally ----------------------------------------------------------------------------------------------------

const counts = computed<TallyItem[]>(() => {
    const tally = { running: 0, stopped: 0, unhealthy: 0, deploying: 0 };
    for (const part of estate.value.stacks) {
        if (part.state === `running`) {
            tally.running++;
        } else if (part.state === `unhealthy`) {
            tally.unhealthy++;
        } else if (part.state === `stopped`) {
            tally.stopped++;
        } else if (part.state === `deploying`) {
            tally.deploying++;
        }
    }
    return [
        { label: `unhealthy`, value: tally.unhealthy, variant: `danger` },
        { label: `deploying`, value: tally.deploying, variant: `info` },
        { label: `running`, value: tally.running, variant: `success`, always: true },
        { label: `stopped`, value: tally.stopped, variant: `neutral` },
    ];
});

// ---- find ---------------------------------------------------------------------------------------------------------

const search = ref(``);
const machineName = (part: StackPart): string => estate.value.machines.find((machine) => machine.key === part.machine)?.name ?? ``;
const found = computed(() => (search.value.trim() === `` ? [] : estate.value.stacks.filter((part) => matches(part, machineName(part), search.value))));
// Enter opens the first stack that answers.
const openFound = (): void => {
    const first = found.value[0];
    if (first !== undefined) {
        openPart(first);
    }
};

// ---- the tape -----------------------------------------------------------------------------------------------------

const now = ref(Date.now());
setInterval(() => (now.value = Date.now()), 60_000);
const since = computed(() => now.value - WINDOW_MS[tapeWindow.value]);
const records = useRecordsSince(
    () => since.value,
    () => lens.value === `machines` && opened.value === undefined,
);
const tape = computed(() =>
    tapeOf({
        now: now.value,
        window: tapeWindow.value,
        boards: boards.reads.value.map((read) => ({ connection: read.connection, alerts: read.board?.alerts ?? [], operations: read.board?.operations ?? [] })),
        records: records.records.value,
        connectionOfDevice: (device) => deviceConnection(device.split(`::`)[0] ?? device),
    }),
);
const partOfLane = (lane: TapeLane): StackPart | undefined =>
    estate.value.stacks.find((part) => laneKey(part.connection, part.name) === lane.key);
const laneMachine = (lane: TapeLane): string | undefined => {
    const part = partOfLane(lane);
    return part === undefined ? (isDeviceConnection(lane.connection) ? deviceOf(lane.connection) : undefined) : machineName(part);
};

// ---- agents -------------------------------------------------------------------------------------------------------

// The fix and .env turns this board started, per stack (the backend remembers the last two hours of them).
const agentsBy = computed(() => {
    const map = new Map<string, BoardAgent>();
    for (const read of boards.reads.value) {
        const agents = read.board?.agents ?? [];
        for (const agent of agents) {
            const part = estate.value.stacks.find((candidate) => candidate.connection === read.connection && candidate.name === agent.stack);
            const known = part === undefined ? undefined : map.get(part.key);
            if (part !== undefined && (known === undefined || known.startedAt < agent.startedAt)) {
                map.set(part.key, agent);
            }
        }
    }
    return map;
});
const agentKeys = computed(() => new Set(agentsBy.value.keys()));

// ---- presses ------------------------------------------------------------------------------------------------------

// Every press on a stack is keyed by its part, so its busy and its refusal follow it across leaving and coming back.
const busyOn = (part: StackPart): boolean => isPressing(part.connection, part.key);
const failureOf = (part: StackPart): string | undefined => pressFailure(part.connection, part.key);
const canGrant = computed(() => {
    const role = api.sandbox.role();
    return role === `owner` || role === `maintainer`;
});
const operationFailure = (part: StackPart): string | undefined => {
    const latest = readOf(part.connection)?.board?.operations.find((operation) => operation.stack === part.name);
    return latest?.error === undefined ? undefined : `${latest.action === `deploy` ? `The deploy` : `The ${latest.action}`} failed: ${latest.error}`;
};

const pressOn = (part: StackPart, work: () => Promise<unknown>): Promise<boolean> =>
    press(part.connection, { busy: part.key, failure: part.key }, async () => {
        await work();
        await boards.refresh(part.connection);
    });

type TerminalWithDevice = { readonly openDevice?: (input: { device: string; container?: string; title?: string }) => Promise<void> };
const pressesFor = (part: StackPart): InspectorPresses => ({
    act: (resource: DeployResource, action: DeployAction) => pressOn(part, () => actOn(part.connection, resource, action)),
    fix: (resource: DeployResource, pick: AgentRunChoice | undefined, lines?: string) =>
        press(part.connection, { busy: part.key, failure: part.key }, () =>
            launchAgent(api, fixCard(part.connection, resource), () => startFix(part.connection, { resource, pick, lines })),
        ),
    environment: (stack: string) =>
        press(part.connection, { busy: part.key, failure: part.key }, () =>
            launchAgent(api, environmentCard(part.connection, stack), () => startEnvironment(part.connection, { stack })),
        ),
    deploy: (environment: DeployEnvironmentWire) => pressOn(part, () => environments.deploy.mutateAsync(environment)),
    rollback: (environment: DeployEnvironmentWire, to: string | undefined) =>
        pressOn(part, () => environments.rollback.mutateAsync({ repo: environment.repo, stack: environment.stack, to })),
    promote: (environment: DeployEnvironmentWire, to: string) =>
        pressOn(part, () => environments.promote.mutateAsync({ repo: environment.repo, from: environment.stack, to })),
    grant: (environment: DeployEnvironmentWire) => pressOn(part, () => environments.grant.mutateAsync(environment)),
    revoke: (environment: DeployEnvironmentWire) => pressOn(part, () => environments.revoke.mutateAsync(environment)),
    link: (repo: string, stack: string) => pressOn(part, () => linkRepo(part.connection, repo, stack)),
    shell: (picked: DeployService) =>
        press(part.connection, { busy: `${part.key}:shell`, failure: part.key }, async () => {
            const terminal = api.terminal as TerminalWithDevice;
            if (terminal.openDevice === undefined) {
                throw new Error(`This Intentic cannot open a shell in a container yet.`);
            }
            const machine = estate.value.machines.find((candidate) => candidate.key === part.machine);
            await terminal.openDevice({
                device: deviceOf(part.connection),
                container: picked.container ?? picked.name,
                title: `${picked.name} on ${machine?.name ?? deviceOf(part.connection)}`,
            });
        }),
});

// A pipeline's presses land on the stack they change.
const environmentPart = (environment: DeployEnvironmentWire): StackPart | undefined =>
    estate.value.stacks.find((part) => part.environment?.repo === environment.repo && part.environment.stack === environment.stack);
const pipelineBusy = (environment: DeployEnvironmentWire): boolean => {
    const part = environmentPart(environment);
    return part !== undefined && busyOn(part);
};
const pipelineDeploy = (environment: DeployEnvironmentWire): void => {
    const part = environmentPart(environment);
    if (part !== undefined) {
        void pressesFor(part).deploy(environment);
    }
};
const pipelinePromote = (from: DeployEnvironmentWire, to: string): void => {
    const target = environmentList.value.find((environment) => environment.repo === from.repo && environment.stack === to);
    const part = target === undefined ? environmentPart(from) : environmentPart(target);
    if (part !== undefined) {
        void pressOn(part, () => environments.promote.mutateAsync({ repo: from.repo, from: from.stack, to }));
    }
};

// ---- deploying a repository ---------------------------------------------------------------------------------------

const deployOpen = ref(false);
// Every computer that answered, with the repositories it can take: those whose repository declares no stacks (a
// declared one deploys as its environment).
const deployTargets = computed<DeployTarget[]>(() => {
    const declaring = new Set(environmentList.value.map((environment) => environment.repo));
    return boards.reads.value
        .filter((read) => isDeviceConnection(read.connection) && read.board?.reachable === true)
        .map((read) => ({
            device: deviceOf(read.connection),
            root: read.board?.deviceRoot,
            repos: (read.board?.repos ?? []).filter((repo) => api.workspace.inProject(repo.repo) && !declaring.has(repo.repo)),
        }));
});
const runDeploy = async (input: { device: string; repo: string; stack: string }): Promise<void> => {
    const connection = deviceConnection(input.device);
    await deployRepo(connection, { repo: input.repo, stack: input.stack });
    await boards.refresh(connection);
};
const setUpEnvironment = (input: { device: string; repo: string; stack: string }): Promise<unknown> => {
    const connection = deviceConnection(input.device);
    return launchAgent(api, environmentCard(connection, input.stack), () => startEnvironment(connection, { stack: input.stack, repo: input.repo }));
};

// ---- Komodo -------------------------------------------------------------------------------------------------------

const komodos = computed(() => connections.value.filter((connection) => !isDeviceConnection(connection)));
const hostStackFor = ref<string | undefined>(undefined);
const hostStackOpen = computed({
    get: () => hostStackFor.value !== undefined,
    set: (value) => {
        if (!value) {
            hostStackFor.value = undefined;
        }
    },
});
const hostStackServers = computed(() => (hostStackFor.value === undefined ? [] : (readOf(hostStackFor.value)?.board?.servers ?? [])));
const runHostStack = async (input: { server: string; folder: string; name?: string | undefined }) => {
    const connection = hostStackFor.value ?? ``;
    const answer = await host().backend.json(`komodo/${encodeURIComponent(connection)}/host-stack`, {
        method: `POST`,
        headers: { "content-type": `application/json` },
        body: JSON.stringify(input),
    });
    await boards.refresh(connection);
    return answer as { stack: string; created: boolean };
};

// ---- shape --------------------------------------------------------------------------------------------------------

const nothingYet = computed(
    () => boards.loaded.value.state === `ready` && estate.value.stacks.length === 0 && estate.value.machines.every((machine) => machine.reachable),
);
const unseen = (connection: string): number => deployBadge(connection)?.count ?? 0;
const unseenTotal = computed(() => connections.value.reduce((sum, connection) => sum + unseen(connection), 0));
const lensOptions = computed(() => [
    { value: `machines` as const, label: `Computers` },
    { value: `pipelines` as const, label: `Pipelines`, disabled: environmentList.value.length === 0 },
]);
const openAgent = (conversationId: string): void => api.chat.openSession(conversationId);
</script>

<template>
    <SplitView title="Deployments" width="full" scroll="page" :scroll-key="openKey">
        <template #info>
            <Await v-if="boards.loaded.value.state !== `failed`" :of="boards.loaded.value" imprint="deployments.tally">
                <StatusTally v-if="estate.stacks.length > 0" :items="counts" />
                <template #fallback><StatusTally :skeleton="2" /></template>
            </Await>
        </template>

        <template #actions>
            <SegmentedControl v-model="lens" :options="lensOptions" size="sm" aria-label="Arrange by" />
            <SearchBar
                v-model="search"
                class="w-56"
                dense
                clearable
                shortcut="mod+k"
                placeholder="Find a stack, service or commit"
                aria-label="Find a stack, service or commit"
                @keydown.enter="openFound"
            />
            <ProjectChip :project="api.workspace.project()" :hidden="estate.hidden" noun="stacks" @clear="api.workspace.setProject(undefined)" />
            <PageAction v-for="komodo in komodos" :key="komodo" icon="folder" :label="`Run a sandbox from a host folder${komodos.length > 1 ? ` (${komodo})` : ``}`" @click="hostStackFor = komodo" />
            <Button v-if="deployTargets.length > 0" label="Deploy" size="small" tier="boring" @click="deployOpen = true">
                <template #icon><Icon name="plus" /></template>
            </Button>
        </template>

        <template #strips>
            <Notice v-for="need in allNeeds ? needs : needs.slice(0, NEEDS_SHOWN)" :key="need.key" :of="need.notice" />
            <Button v-if="!allNeeds && needs.length > NEEDS_SHOWN" class="self-start" :label="`${needs.length - NEEDS_SHOWN} more`" size="small" tier="quiet" @click="allNeeds = true" />
            <Notice v-for="notice in strips" :key="notice.title" :of="notice" />
        </template>

        <template #detail>
            <Await :of="boards.loaded.value" imprint="deployments.estate" label="Reading your computers">
                <template #fallback>
                    <div class="flex flex-wrap gap-3" role="status" aria-busy="true">
                        <div v-for="index in 2" :key="index" class="ui-card flex min-w-72 flex-1 basis-0 flex-col gap-2">
                            <span class="skeleton block h-3 w-24" aria-hidden="true" />
                            <SkeletonRows :rows="3" description />
                        </div>
                    </div>
                </template>

                <PipelinesLens
                    v-if="lens === `pipelines`"
                    :stacks="estate.stacks"
                    :environments="environmentList"
                    :busy-on="pipelineBusy"
                    @open="(part) => openPart(part)"
                    @deploy="pipelineDeploy"
                    @promote="pipelinePromote"
                />

                <!-- One stack open: the map folds to a rail beside it; on a narrow pane the inspector takes the page. -->
                <!-- The container is its own element: a container query reads an ancestor, never the box it styles. -->
                <div v-else-if="opened && openedMachine" ref="openFrame" class="@container min-w-0">
                    <div class="flex min-w-0 flex-col gap-6 @3xl:flex-row @3xl:items-start">
                        <aside class="hidden min-w-0 flex-col items-start gap-2 @3xl:flex @3xl:w-1/3">
                            <Button label="All computers" size="small" tier="quiet" aria-keyshortcuts="Escape" v-tooltip.top="`Esc`" @click="openPart(undefined)">
                                <template #icon><Icon name="arrow-left" /></template>
                            </Button>
                            <EstateMap
                                class="self-stretch"
                                :machines="estate.machines"
                                :open-key="openKey"
                                :query="search"
                                :agents="agentKeys"
                                rail
                                @open="pressPart"
                                @retry="(connection) => boards.refresh(connection)"
                                @devices="api.navigate(`/devices`)"
                            />
                        </aside>
                        <div class="min-w-0 flex-1">
                            <StackInspector
                                :key="opened.key"
                                :part="opened"
                                :machine="openedMachine"
                                :board="readOf(opened.connection)?.board"
                                :environments="environmentList"
                                :tab="tab"
                                :service="service"
                                :busy="busyOn(opened)"
                                :error="failureOf(opened) ?? operationFailure(opened)"
                                :can-grant="canGrant"
                                :agent="agentsBy.get(opened.key)"
                                :presses="pressesFor(opened)"
                                @close="openPart(undefined)"
                                @tab="setTab"
                                @service="setService"
                                @open-agent="openAgent"
                            />
                        </div>
                    </div>
                </div>

                <div v-else class="flex min-w-0 flex-col gap-8">
                    <div v-if="openKey && !opened" class="flex items-center gap-2 text-xs text-muted">
                        <span>That stack is not on any computer this sandbox reads now.</span>
                        <Button label="Close" size="small" tier="quiet" @click="openPart(undefined)" />
                    </div>
                    <div v-if="nothingYet" class="flex flex-col items-start gap-3 py-6">
                        <p class="text-sm text-muted">No compose stacks run on your computers yet.</p>
                        <Button v-if="deployTargets.length > 0" label="Deploy a repository" size="small" tier="accent" @click="deployOpen = true">
                            <template #icon><Icon name="plus" /></template>
                        </Button>
                    </div>
                    <EstateMap
                        :machines="estate.machines"
                        :open-key="openKey"
                        :query="search"
                        :agents="agentKeys"
                        @open="pressPart"
                        @retry="(connection) => boards.refresh(connection)"
                        @devices="api.navigate(`/devices`)"
                    />
                    <ChangeTape
                        v-model:window="tapeWindow"
                        :tape="tape"
                        :seen-at="lastLooked"
                        :machine-of="laneMachine"
                        @open="(lane) => openPart(partOfLane(lane))"
                    />
                    <p v-if="unseenTotal > 0" class="sr-only">{{ unseenTotal }} new since you last looked</p>
                </div>
            </Await>
        </template>
    </SplitView>

    <HostStackDialog v-model="hostStackOpen" :connection="hostStackFor ?? ``" :servers="hostStackServers" :run="runHostStack" />
    <DeployDialog v-model="deployOpen" :targets="deployTargets" :run="runDeploy" :environment="setUpEnvironment" />
</template>
