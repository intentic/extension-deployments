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
    RowGroup,
    SkeletonRows,
    SplitView,
    timeAgo,
    useNarrow,
    useNow,
} from "@intentic/extension-ui";
import { computed, onScopeDispose, ref, watch } from "vue";
import { seenOf, startVisit, tellBoards } from "./attention";
import ChangeFeed from "./board/ChangeFeed.vue";
import EstateRail from "./board/EstateRail.vue";
import MachineGroup from "./board/MachineGroup.vue";
import Pipelines from "./board/Pipelines.vue";
import StateFilter from "./board/StateFilter.vue";
import { type Change, changesOf, type FeedWindow, stackRef, WINDOW_MS, windowOf } from "./changes";
import { type AgentPress, type DeployAction, type DeployAgent, type DeployResource, type DeployService, deviceConnection, deviceOf, isDeviceConnection } from "./contract";
import DeployDialog, { type DeployTarget } from "./DeployDialog.vue";
import type { DeployEnvironmentWire, StackRefWire } from "./deploysWire";
import { type BoardRead, estateOf, type Filter, filterOf, type InspectorTab, type Scope, scopeOf, showOf, type StackPart, tabOf, viewOf } from "./estate";
import HostStackDialog from "./HostStackDialog.vue";
import { host } from "./host";
import StackInspector, { type InspectorPresses } from "./inspector/StackInspector.vue";
import { startEnvironment, startFix } from "./launchAgent";
import { isPressing, press, type Press, pressFailure, watchPresses } from "./presses";
import { useEnvironments } from "./useEnvironments";
import { actOn, deployRepo, linkRepo, useEstateBoards, useRecordsWithin } from "./useEstate";

// THE ESTATE, BESIDE ITS INDEX (estate.ts has the why, 2026-12-22). The index names every computer and pipeline and carries
// the rail tile's badge on to where it comes from (badge.ts); it narrows the page and never gates it, so the page opens on
// everything:
// 1. which of the stacks are listed, a filter over the list (2026-12-29; until then its answers stood in the index as places)
// 2. every computer as a list of its stacks, worst first, each problem under its stack in full
// 3. what changed, in words, beside the list where there is room and under it where there is not
// A row opens its stack in the inspector, in the list's place, while the index stays where it was: the ones beside it on
// the same computer are a press away. What is shown, what is open, which service, which tab and how far back the changes
// reach are all in the URL. Unlike the app's other indexes it does not reopen where it was left: a page asked "is
// anything broken?" that came back on one computer would answer for that computer alone.
// The way back is the button over the open stack, the index, Esc, and the browser's Back.

const props = defineProps<{ connections?: readonly string[] }>();
const api = host();
const connections = computed<readonly string[]>(() => (props.connections === undefined || props.connections.length === 0 ? [`komodo`] : props.connections));

// ---- reads --------------------------------------------------------------------------------------------------------

const boards = useEstateBoards(connections);
const environments = useEnvironments(() => true);
const environmentList = computed<readonly DeployEnvironmentWire[]>(() => environments.overview.value?.environments ?? []);
// What each computer runs, off its connection: what draws it in the index (marks.ts).
const platforms = computed(
    () => new Map(api.workspace.capabilities().flatMap(({ kind, id, config }) => (kind === `device` && typeof config[`platform`] === `string` ? [[id, config[`platform`]] as const] : []))),
);
const estate = computed(() =>
    estateOf({
        reads: boards.reads.value,
        environments: environmentList.value,
        manifestErrors: environments.overview.value?.manifestErrors ?? [],
        inProject: (repo) => api.workspace.inProject(repo),
        seenOf,
        platformOf: (device) => platforms.value.get(device),
    }),
);
const readOf = (connection: string): BoardRead | undefined => boards.reads.value.find((read) => read.connection === connection);

// ---- the URL ------------------------------------------------------------------------------------------------------

const query = computed(() => api.route.query());
const scope = computed<Scope>(() => {
    // `?lens=pipelines` was the view's switch to every repository's pipeline until 2026-12-22; a link that still says it
    // lands on the first.
    const [first] = environmentList.value;
    if (query.value[`lens`] === `pipelines` && first !== undefined) {
        return { kind: `repo`, repo: first.repo };
    }
    const asked = scopeOf(query.value[`show`]);
    // A computer or repository that is gone (unpaired, its manifest removed) reads as everything, not as an empty page.
    const gone =
        (asked.kind === `computer` && boards.loaded.value.state === `ready` && !estate.value.machines.some((machine) => machine.key === asked.key)) ||
        (asked.kind === `repo` && environments.loaded.value.state === `ready` && !repos.value.includes(asked.repo));
    return gone ? { kind: `all` } : asked;
});
// What is asked of the stacks holds from one place to the next, so "what needs somebody" is walked computer by computer.
const filter = computed<Filter>({
    get: () => filterOf(query.value[`state`], query.value[`show`]),
    set: (next) => api.route.setQuery({ state: next === `all` ? undefined : next, show: showOf(scope.value), open: undefined, service: undefined, tab: undefined }, { push: true }),
});
const setScope = (next: Scope): void => {
    api.route.setQuery(
        { show: showOf(next), state: filter.value === `all` ? undefined : filter.value, lens: undefined, open: undefined, service: undefined, tab: undefined },
        { push: true },
    );
};
const openKey = computed(() => query.value[`open`]);
const tab = computed(() => tabOf(query.value[`tab`]));
const service = computed(() => query.value[`service`] || undefined);
const feedWindow = computed<FeedWindow>({
    get: () => windowOf(query.value[`window`]),
    set: (next) => api.route.setQuery({ window: next === `24h` ? undefined : next }),
});
const openPart = (part: StackPart | undefined): void => {
    api.route.setQuery({ open: part?.key, service: undefined, tab: undefined, repo: undefined, stack: undefined }, { push: true });
};
const setTab = (next: InspectorTab): void => api.route.setQuery({ tab: next === `logs` ? undefined : next });
const setService = (next: string | undefined): void => api.route.setQuery({ service: next });

const opened = computed(() => estate.value.stacks.find((part) => part.key === openKey.value));
const openedMachine = computed(() => estate.value.machines.find((machine) => machine.key === opened.value?.machine));

// The repositories that declare stacks, a pipeline each in the index.
const repos = computed(() =>
    [...new Set(environmentList.value.map((environment) => environment.repo).filter((repo) => api.workspace.inProject(repo)))].toSorted((a, b) => a.localeCompare(b)),
);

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

// Opening the estate is reading every connection on it, so the first full read starts the visit and leaving ends it: until
// then the rail's badge and what it counted here both stand (attention.ts). When the reader last looked, as the changes mark
// it, is the oldest mark among the boards, read before the visit moves it.
const lastLooked = ref<number | undefined>(undefined);
let endVisit: (() => void) | undefined;
onScopeDispose(() => endVisit?.());
watch(
    () => boards.reads.value,
    (reads) => {
        tellBoards(reads);
        if (endVisit !== undefined || reads.length === 0 || reads.some((read) => read.board === undefined && read.failed === undefined)) {
            return;
        }
        const seen = reads.flatMap(({ connection, board }) => (board === undefined ? [] : [seenOf(connection, board)])).filter((at) => at !== undefined);
        lastLooked.value = seen.length === 0 ? undefined : Math.min(...seen);
        endVisit = startVisit(reads);
    },
    { immediate: true },
);

// ---- what belongs to no computer -----------------------------------------------------------------------------------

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
    for (const incident of estate.value.loose) {
        notices.push({ tone: incident.tone, title: incident.summary, detail: timeAgo(incident.alert.ts) });
    }
    for (const error of estate.value.manifestErrors) {
        notices.push({ tone: `warning`, title: `${error.repo}: .intentic/stacks.json does not parse`, detail: error.error });
    }
    return notices;
});

// ---- find ---------------------------------------------------------------------------------------------------------

const search = ref(``);
const machineName = (part: StackPart): string => estate.value.machines.find((machine) => machine.key === part.machine)?.name ?? ``;
const searching = computed(() => search.value.trim() !== ``);
// What the list shows: the place, narrowed, or everything that answers the search.
const views = computed(() => viewOf(estate.value, scope.value, filter.value, search.value));
const found = computed(() => views.value.reduce((count, view) => count + view.stacks.length, 0));
// Enter opens the first stack that answers.
const openFound = (): void => {
    const first = !searching.value ? undefined : views.value[0]?.stacks[0];
    if (first !== undefined) {
        openPart(first);
    }
};
const NOTHING: Readonly<Record<Exclude<Filter, `all`>, string>> = {
    needs: `Nothing needs attention.`,
    updates: `Every stack runs the newest of its images.`,
    stopped: `Nothing is stopped.`,
};
const nothing = computed(() => (filter.value === `all` ? undefined : NOTHING[filter.value]));
const emptyWords = computed(() => (searching.value ? `No stack, service or commit matches “${search.value.trim()}”.` : nothing.value));
// Where the button over an open stack leads: the list it was opened from.
const backTo = computed(() => {
    const at = scope.value;
    return at.kind === `repo` ? at.repo : at.kind === `computer` ? (estate.value.machines.find((machine) => machine.key === at.key)?.name ?? `All stacks`) : `All stacks`;
});

// ---- what changed ---------------------------------------------------------------------------------------------------

const now = useNow(true, 60_000);
const records = useRecordsWithin(
    () => WINDOW_MS[feedWindow.value],
    () => opened.value === undefined,
);
const changes = computed(() =>
    changesOf({
        now: now.value,
        window: feedWindow.value,
        boards: boards.reads.value.map((read) => ({ connection: read.connection, alerts: read.board?.alerts ?? [], operations: read.board?.operations ?? [] })),
        records: records.records.value,
        connectionOfDevice: (device) => deviceConnection(device.split(`::`)[0] ?? device),
    }),
);
const partsByRef = computed(() => new Map(estate.value.stacks.map((part) => [stackRef(part.connection, part.name), part] as const)));
const partOf = (change: Change): StackPart | undefined => partsByRef.value.get(stackRef(change.connection, change.stack));
const placeOf = (change: Change): string | undefined => {
    const part = partOf(change);
    return part === undefined ? (isDeviceConnection(change.connection) ? deviceOf(change.connection) : undefined) : machineName(part);
};
// The changes of what the page shows. Everything keeps the ones whose stack is gone since; a narrower scope is its stacks.
const shownChanges = computed(() => {
    const at = scope.value;
    if (at.kind === `all` && filter.value === `all` && !searching.value) {
        return changes.value;
    }
    if (at.kind === `repo` && !searching.value) {
        return changes.value.filter((change) => partOf(change)?.environment?.repo === at.repo);
    }
    const shown = new Set(views.value.flatMap((view) => [...view.stacks, ...view.resting].map((part) => part.key)));
    return changes.value.filter((change) => shown.has(partOf(change)?.key ?? ``));
});

// The list and the changes side by side once both have a line's worth of room: the list's columns want 48rem, the
// changes 22.
const board = ref<HTMLElement | undefined>(undefined);
const stacked = useNarrow(board, 74);

// ---- agents -------------------------------------------------------------------------------------------------------

// The agents this board put on a stack; its row marks only one still in play.
const agentsOn = (part: StackPart): readonly DeployAgent[] => (readOf(part.connection)?.board?.agents ?? []).filter((agent) => agent.stack === part.name);
const agentKeys = computed(() => new Set(estate.value.stacks.filter((part) => agentsOn(part).some((agent) => agent.ongoing)).map((part) => part.key)));

// ---- presses ------------------------------------------------------------------------------------------------------

// Every press on a stack is keyed by its part, so its busy and its refusal follow it across leaving and coming back.
const watching = watchPresses();
onScopeDispose(() => watching.dispose());
const busyOn = (part: StackPart): boolean => isPressing(part.connection, part.key);
const shellKey = (part: StackPart): string => `${part.key}:shell`;
const failureOf = (part: StackPart): string | undefined => pressFailure(part.connection, part.key) ?? pressFailure(part.connection, shellKey(part));
const canGrant = computed(() => {
    const role = api.sandbox.role();
    return role === `owner` || role === `maintainer`;
});
const operationFailure = (part: StackPart): string | undefined => {
    const latest = readOf(part.connection)?.board?.operations.find((operation) => operation.stack === part.name);
    return latest?.error === undefined ? undefined : `${latest.action === `deploy` ? `The deploy` : `The ${latest.action}`} failed: ${latest.error}`;
};

const pressOn = (part: StackPart, { work, ...said }: Press): void =>
    void press(part.connection, part.key, {
        ...said,
        work: async () => {
            await work();
            await boards.refresh(part.connection);
        },
    });
const ACTION_WORDS: Readonly<Record<DeployAction, { readonly doing: string; readonly verb: string }>> = {
    deploy: { doing: `Redeploying`, verb: `redeploy` },
    pull: { doing: `Updating`, verb: `update` },
    restart: { doing: `Restarting`, verb: `restart` },
    start: { doing: `Starting`, verb: `start` },
    stop: { doing: `Stopping`, verb: `stop` },
};
const promoteOn = (part: StackPart, from: DeployEnvironmentWire, to: string): void =>
    pressOn(part, {
        what: `Promoting ${from.stack} to ${to}`,
        failed: `Couldn't promote ${from.stack} to ${to}`,
        work: () => environments.promote.mutateAsync({ repo: from.repo, from: from.stack, to }),
    });

const pressesFor = (part: StackPart): InspectorPresses => ({
    act: (resource: DeployResource, action: DeployAction) =>
        pressOn(part, {
            what: `${ACTION_WORDS[action].doing} ${part.name}`,
            failed: `Couldn't ${ACTION_WORDS[action].verb} ${part.name}`,
            work: () => actOn(part.connection, resource, action),
        }),
    fix: (resource: DeployResource, asked: AgentPress, lines?: string) => void startFix(part.connection, { resource, press: asked, lines }),
    environment: (stack: string, press: AgentPress) => void startEnvironment(part.connection, { stack, press }),
    deploy: (environment: DeployEnvironmentWire) =>
        pressOn(part, {
            what: `Queueing a deploy of ${part.name}`,
            failed: `Couldn't deploy ${part.name}`,
            work: () => environments.deploy.mutateAsync(environment),
        }),
    rollback: (environment: DeployEnvironmentWire, to: string | undefined) =>
        pressOn(part, {
            what: `Rolling ${part.name} back`,
            failed: `Couldn't roll ${part.name} back`,
            work: () => environments.rollback.mutateAsync({ repo: environment.repo, stack: environment.stack, to }),
        }),
    promote: (environment: DeployEnvironmentWire, to: string) => promoteOn(part, environment, to),
    grant: (environment: DeployEnvironmentWire) =>
        pressOn(part, {
            what: `Granting ${part.name} its secrets`,
            failed: `Couldn't grant ${part.name} its secrets`,
            work: () => environments.grant.mutateAsync(environment),
        }),
    revoke: (environment: DeployEnvironmentWire) =>
        pressOn(part, {
            what: `Revoking ${part.name}'s secrets`,
            failed: `Couldn't revoke ${part.name}'s secrets`,
            work: () => environments.revoke.mutateAsync(environment),
        }),
    link: (repo: string, stack: string) =>
        pressOn(part, { what: `Linking ${repo} to ${stack}`, failed: `Couldn't link ${repo} to ${stack}`, work: () => linkRepo(part.connection, repo, stack) }),
    // Under a key of its own: a shell opens while the stack is busy with something else.
    shell: (picked: DeployService) =>
        void press(part.connection, shellKey(part), {
            what: `Opening a shell in ${picked.name}`,
            failed: `Couldn't open a shell in ${picked.name}`,
            work: async () => {
                const machine = estate.value.machines.find((candidate) => candidate.key === part.machine);
                await api.terminal.openDevice({
                    device: deviceOf(part.connection),
                    container: picked.container ?? picked.name,
                    title: `${picked.name} on ${machine?.name ?? deviceOf(part.connection)}`,
                });
            },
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
        pressesFor(part).deploy(environment);
    }
};
const pipelinePromote = (from: DeployEnvironmentWire, to: string): void => {
    const target = environmentList.value.find((environment) => environment.repo === from.repo && environment.stack === to);
    const part = target === undefined ? environmentPart(from) : environmentPart(target);
    if (part !== undefined) {
        promoteOn(part, from, to);
    }
};

// ---- deploying a repository ---------------------------------------------------------------------------------------

const deployOpen = ref(false);
// The computer the page is on is the one a deploy from it goes to.
const deployDevice = computed(() => {
    const at = scope.value;
    return at.kind === `computer` && deployTargets.value.some((target) => deviceConnection(target.device) === at.key) ? deviceOf(at.key) : undefined;
});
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
const setUpEnvironment = ({ device, repo, stack, press }: { device: string; repo: string; stack: string; press: AgentPress }): Promise<void> =>
    startEnvironment(deviceConnection(device), { stack, repo, press });

// ---- Komodo -------------------------------------------------------------------------------------------------------

// The ones that answer: a stack cannot be pointed at a server nobody can reach, and the list says why.
const komodos = computed(() => connections.value.filter((connection) => !isDeviceConnection(connection) && readOf(connection)?.board?.reachable === true));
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

// A pipeline is its stages, whatever state they are in; and until the computers are read there is nothing to narrow.
const filterable = computed(() => scope.value.kind !== `repo` && estate.value.stacks.length > 0);
const nothingYet = computed(
    () => boards.loaded.value.state === `ready` && estate.value.stacks.length === 0 && estate.value.machines.every((machine) => machine.reachable),
);
</script>

<template>
    <SplitView title="Deployments" width="full" scroll="page" :scroll-key="openKey ?? `${showOf(scope) ?? ``}:${filter}`">
        <!-- Drawn while the computers are read too: SplitView settles on docking an index from the slots it is first given. -->
        <template #rail>
            <EstateRail
                v-model:query="search"
                :estate="estate"
                :scope="scope"
                :open-key="opened?.key"
                :repos="repos"
                :reading="boards.loaded.value.state !== `ready` && boards.loaded.value.state !== `failed`"
                @scope="setScope"
                @open="(part) => openPart(part)"
                @close="openPart(undefined)"
                @find="openFound"
            />
        </template>

        <!-- On the line of the page's own actions, where there was nothing: the way back over an open stack, else which stacks. -->
        <template #trail>
            <Button v-if="openKey" :label="backTo" size="small" tier="quiet" @click="openPart(undefined)">
                <template #icon><Icon name="arrow-left" /></template>
            </Button>
            <!-- With none found the page says so where they would stand. -->
            <p v-else-if="searching" class="text-sm text-muted" :class="found === 0 ? `sr-only` : ``">{{ found }} {{ found === 1 ? `stack matches` : `stacks match` }} “{{ search.trim() }}”</p>
            <StateFilter v-else-if="filterable" v-model="filter" :estate="estate" :scope="scope" />
        </template>

        <template #actions>
            <ProjectChip :project="api.workspace.project()" :hidden="estate.hidden" noun="stacks" @clear="api.workspace.setProject(undefined)" />
            <PageAction
                v-for="komodo in komodos"
                :key="komodo"
                quiet
                icon="folder"
                :label="`Run a sandbox from a host folder${komodos.length > 1 ? ` (${komodo})` : ``}`"
                @click="hostStackFor = komodo"
            />
            <Button v-if="deployTargets.length > 0" label="Deploy" size="small" tier="boring" @click="deployOpen = true">
                <template #icon><Icon name="plus" /></template>
            </Button>
        </template>

        <template #strips>
            <Notice v-for="notice in strips" :key="notice.title" :of="notice" />
        </template>

        <template #detail="{ compact }">
            <Await :of="boards.loaded.value" imprint="deployments.estate" label="Reading your computers">
                <template #fallback>
                    <div class="flex min-w-0 flex-col gap-7" role="status" aria-busy="true">
                        <div v-for="rows in [4, 2, 3]" :key="rows" class="flex min-w-0 flex-col gap-2.5">
                            <span class="skeleton ml-1 block h-3 w-24" aria-hidden="true" />
                            <RowGroup><SkeletonRows :rows="rows" lead description /></RowGroup>
                        </div>
                    </div>
                </template>

                <div v-if="opened && openedMachine" ref="openFrame" class="min-w-0">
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
                        :agents="agentsOn(opened)"
                        :presses="pressesFor(opened)"
                        @tab="setTab"
                        @service="setService"
                    />
                </div>

                <div v-else ref="board" class="flex min-w-0 gap-x-10 gap-y-8" :class="stacked ? `flex-col` : `items-start`">
                    <div class="flex min-w-0 flex-1 flex-col gap-7" :class="stacked ? `w-full` : ``">
                        <!-- Too narrow for the index, the page's head is its title's: the filter stands over the list. -->
                        <StateFilter v-if="compact && filterable && !searching" v-model="filter" class="-mb-2 flex-wrap" :estate="estate" :scope="scope" />
                        <div v-if="openKey" class="flex items-center gap-2 text-xs text-muted">
                            <span>That stack is not on any computer this sandbox reads now.</span>
                            <Button label="Close" size="small" tier="quiet" @click="openPart(undefined)" />
                        </div>
                        <Pipelines
                            v-if="scope.kind === `repo` && !searching"
                            :repo="scope.repo"
                            :stacks="estate.stacks"
                            :environments="environmentList"
                            :busy-on="pipelineBusy"
                            @open="(part) => openPart(part)"
                            @deploy="pipelineDeploy"
                            @promote="pipelinePromote"
                        />
                        <div v-else-if="nothingYet && scope.kind === `all` && filter === `all`" class="flex flex-col items-start gap-3 py-6">
                            <p class="text-sm text-muted">No compose stacks run on your computers yet.</p>
                            <Button v-if="deployTargets.length > 0" label="Deploy a repository" size="small" tier="accent" @click="deployOpen = true">
                                <template #icon><Icon name="plus" /></template>
                            </Button>
                        </div>
                        <p v-else-if="views.length === 0 && emptyWords" class="py-6 text-sm text-muted">{{ emptyWords }}</p>
                        <template v-else>
                            <MachineGroup
                                v-for="view in views"
                                :key="view.machine.key"
                                :view="view"
                                :agents="agentKeys"
                                :alone="scope.kind === `computer` && !searching"
                                :empty="nothing"
                                @open="(part) => openPart(part)"
                                @show="setScope({ kind: `computer`, key: view.machine.key })"
                                @retry="boards.refresh(view.machine.connection)"
                                @devices="api.navigate(`/devices`)"
                            />
                        </template>
                    </div>
                    <!-- A search that found no stack has said so already; "nothing changed" beside it is a second nothing. -->
                    <ChangeFeed
                        v-if="views.length > 0 || !searching"
                        v-model:window="feedWindow"
                        :class="stacked ? `w-full max-w-3xl` : `w-80 shrink-0`"
                        :changes="shownChanges"
                        :seen-at="lastLooked"
                        :place-of="placeOf"
                        :openable="(change) => partOf(change) !== undefined"
                        @open="(change) => openPart(partOf(change))"
                    />
                </div>
            </Await>
        </template>
    </SplitView>

    <HostStackDialog v-model="hostStackOpen" :connection="hostStackFor ?? ``" :servers="hostStackServers" :run="runHostStack" />
    <DeployDialog v-model="deployOpen" :targets="deployTargets" :device="deployDevice" :run="runDeploy" :environment="setUpEnvironment" />
</template>
