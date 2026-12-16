<script setup lang="ts">
import {
    type DeployAction,
    type DeployOperation,
    type DeployRepoLink,
    type DeployResource,
    type DeployServer,
    deviceConnection,
    deviceOf,
    isDeviceConnection,
} from "./contract";
import type { DeployEnvironmentWire, StackRefWire } from "./deploysWire";
import { host } from "./host.js";
import {
    Await,
    Button,
    Notice,
    noticeOf,
    type NoticeModel,
    PageAction,
    Picker,
    type PickerOption,
    ProjectChip,
    Row,
    RowGroup,
    SkeletonRows,
    SplitView,
    StatusTally,
    type AgentRunChoice,
    type TallyItem,
    ui,
    useRailMemory,
} from "@intentic/extension-ui";
import { computed, ref, watch } from "vue";
import { deployBadge, markDeploymentsSeen } from "./attention";
import { incidents, topTier } from "./incidents";
import DeployDialog from "./DeployDialog.vue";
import EnvironmentRow from "./EnvironmentRow.vue";
import { environmentsOnBoard, environmentState, promotionTargets } from "./environments";
import DeviceRepoRow from "./DeviceRepoRow.vue";
import HostStackDialog from "./HostStackDialog.vue";
import IncidentRow from "./IncidentRow.vue";
import KomodoLink from "./KomodoLink.vue";
import { environmentCard, fixCard, launchAgent } from "./launchAgent";
import { isPressing, press, pressFailure } from "./presses";
import RepoLinkRow from "./RepoLinkRow.vue";
import ResourceRow from "./ResourceRow.vue";
import { sandboxNote } from "./sandboxNote";
import ServerMeta from "./ServerMeta.vue";
import { startEnvironment, startFix, useDeploymentBoard } from "./useDeploymentBoard";
import { useEnvironments } from "./useEnvironments";

// Is what's running healthy, and what changed: a different question from Live status's drift-against-declared-state;
// gated on a Komodo connection or a paired computer rather than a repo. Reading order is worst-first:
// 1. what needs you, as its own group headed in its state's ink
// 2. one tally on the title row
// 3. on a computer's board, the managed environments it runs (the stacks repositories declare in .intentic/stacks.json)
// 4. resources grouped by host
// 5. the repo → stack links (setup, not operations); on a computer's board, the repos to deploy there

// Every connected Komodo and every paired computer (`device:<id>`), handed over by detect(); one view switches between
// them rather than one tile each.
const props = defineProps<{ connections?: readonly string[] }>();
const api = host();
// A directly-mounted view with none falls back to the default id.
const connections = computed<readonly string[]>(() => (props.connections === undefined || props.connections.length === 0 ? [`komodo`] : props.connections));

// Which one is open lives in the URL (`?connection=`), so it is linkable and Back works; the bare address reopens on the
// last one picked in this browser, else the first.
const chosen = computed<string | undefined>({
    get: () => api.route.query()[`connection`],
    set: (next) => api.route.setQuery({ connection: next }),
});
// Picks write through the memory; a URL naming a connection (a shared link, Back) is remembered too.
const pick = useRailMemory(`deployments.connection`, chosen, () => connections.value);
const choose = (next: string | undefined): void => {
    if (next !== undefined) {
        pick.value = next;
    }
};
const capability = computed(() => {
    const named = chosen.value;
    return named !== undefined && connections.value.includes(named) ? named : (connections.value[0] ?? `komodo`);
});
// Each connection's own unseen count, so the switcher says which estate the rail's number came from.
const connectionOptions = computed<PickerOption[]>(() =>
    connections.value.map((name) => {
        const count = deployBadge(name)?.count;
        const device = isDeviceConnection(name);
        return {
            value: name,
            label: device ? deviceOf(name) : name,
            icon: device ? `server` : `box`,
            mono: true,
            ...(count === undefined ? {} : { description: `${count} new` }),
        };
    }),
);
const { loaded, board, act, link, hostStack, deploy, refetch } = useDeploymentBoard(capability);

// A computer the owner paired rather than a Komodo: no Komodo pages to link to, no host-folder stacks, and its repo rows
// deploy instead of linking.
const isDevice = computed(() => isDeviceConnection(capability.value));
const deviceName = computed(() => deviceOf(capability.value));

// A link that names an environment (`?repo=&stack=`, what a forge's deployment links back to): the board switches to the
// computer it runs on, once, and opens its row.
const linked = computed<StackRefWire | undefined>(() => {
    const query = api.route.query();
    const repo = query[`repo`];
    const stack = query[`stack`];
    return repo === undefined || stack === undefined || repo === `` || stack === `` ? undefined : { repo, stack };
});
const followed = ref(false);
// Read on a computer's board, and once for a link that has to find its computer first.
const environments = useEnvironments(() => isDevice.value || (linked.value !== undefined && !followed.value));
const environmentsRead = computed(() => environments.overview.value);
watch(
    [environmentsRead, linked],
    ([overview, target]) => {
        if (followed.value || overview === undefined || target === undefined) {
            return;
        }
        followed.value = true;
        const found = overview.environments.find((environment) => environment.repo === target.repo && environment.stack === target.stack);
        const connection = found?.deviceId === undefined ? undefined : deviceConnection(found.deviceId);
        if (connection !== undefined && connections.value.includes(connection) && connection !== capability.value) {
            choose(connection);
        }
    },
    { immediate: true },
);

// Opening a connection counts as reading it; only when it opens, or a background poll would swallow a new breakage.
watch(capability, (name) => void markDeploymentsSeen(name), { immediate: true });

const open = computed(() => topTier(incidents(board.value?.alerts ?? [])));
// topTier returns one tier; undefined when nothing is open, which also hides the group.
const worst = computed(() => open.value[0]?.tone);
// A group that IS a state heads itself in that state's ink; an image update is news, not a breakage, so it stays neutral.
const openLabel = computed(() => (worst.value === `info` ? `Updates available` : `Needs you`));
const openTone = computed(() => (worst.value === `danger` || worst.value === `warning` ? worst.value : undefined));
// The fix is the step asked of the reader on a lone breakage; repeated down a list of them it is quiet.
const fixTier = computed(() => (worst.value === `danger` && open.value.length === 1 ? `accent` : `quiet`));

const allResources = computed(() => board.value?.resources ?? []);
const servers = computed(() => board.value?.servers ?? []);
const allRepos = computed(() => board.value?.repos ?? []);
// A computer's board with the workspace's managed environments joined in (environments.ts): those this computer runs,
// in the open project; its raw stack rows less the ones an environment manages; its repo rows less the repositories that
// declare stacks, which deploy as environments. Nothing changes on a Komodo board, or where no repository declares any.
const onBoard = computed(() => {
    const overview = environmentsRead.value;
    if (!isDevice.value) {
        return undefined;
    }
    return environmentsOnBoard({
        device: deviceName.value,
        resources: allResources.value,
        repos: allRepos.value,
        environments: overview?.environments ?? [],
        manifestErrors: overview?.manifestErrors ?? [],
        inProject: (repo) => api.workspace.inProject(repo),
    });
});
const resources = computed(() => onBoard.value?.resources ?? allResources.value);
const boardEnvironments = computed<readonly DeployEnvironmentWire[]>(() => onBoard.value?.environments ?? []);
const manifestErrors = computed(() => onBoard.value?.manifestErrors ?? []);
// A sandbox from before managed deploys says so on each environment's own row (its problems, and a deploy's refusal).
const allEnvironments = computed<readonly DeployEnvironmentWire[]>(() => environmentsRead.value?.environments ?? []);
// The open project's repositories only (api.workspace.inProject): the board comes from the Komodo routes, not from
// repos(), so the view narrows its repo rows itself and says on its chip how many it put out of sight.
const shownRepos = computed(() => onBoard.value?.repos ?? allRepos.value);
const repos = computed(() => shownRepos.value.filter((entry) => api.workspace.inProject(entry.repo)));
const projectHidden = computed(() => shownRepos.value.length - repos.value.length + (onBoard.value?.hidden ?? 0));
const stackNames = computed(() => resources.value.filter((resource) => resource.kind === `stack`).map((resource) => resource.name));

// "Run a sandbox from a host folder": offered once Komodo has a server to put it on.
const hostStackOpen = ref(false);
const runHostStack = (input: { server: string; folder: string; name?: string | undefined }) => hostStack.mutateAsync(input);

// Links to Komodo's stacks list: the level this view is really about, same route family as each row's link.
const stacksUrl = computed(() => (board.value === undefined ? undefined : `${board.value.komodoUrl}/stacks`));

// Empty resources doesn't mean an empty Komodo: a permission-less key gets an empty array from Komodo too. `viewer`
// absent might just mean an older daemon, so that gets its own case rather than assuming emptiness. The two that are a
// key's problem are a notice with what to change; a Komodo that really is empty is the list's own empty state.
const emptyReason = computed<{ readonly notice?: NoticeModel; readonly empty?: string } | undefined>(() => {
    // Raw rows before an environment took their place: a computer whose stacks are all managed is not an empty one.
    if (allResources.value.length > 0 || boardEnvironments.value.length > 0 || board.value === undefined || !board.value.reachable) {
        return undefined;
    }
    if (isDevice.value) {
        return {
            empty:
                repos.value.length > 0
                    ? `No compose stacks run on ${deviceName.value} yet. Deploy a repository below.`
                    : `No compose stacks run on ${deviceName.value} yet. A workspace repository with a compose file at its root can be deployed here.`,
        };
    }
    const viewer = board.value.viewer;
    if (viewer === undefined) {
        return {
            notice: {
                tone: `warning`,
                title: `Komodo returned nothing`,
                detail:
                    `If you expect stacks or deployments here, the API key's user most likely has no permissions on them: Komodo ` +
                    `answers every list with nothing rather than refusing. Check that user in Komodo, or use a key made on an admin account.`,
            },
        };
    }
    if (!viewer.admin) {
        return {
            notice: {
                tone: `warning`,
                title: `This API key can't see anything in Komodo`,
                detail:
                    `The key acts as "${viewer.username}", which is not an admin and has no permissions on any resource. Grant that ` +
                    `user access in Komodo (Settings → Users → ${viewer.username}), or replace the key with one made on an admin account.`,
            },
        };
    }
    return { empty: `Komodo has no stacks or deployments yet. Once you add one there, it appears here.` };
});

// Orientation tally: `running` always shows, even at zero, since an entirely silent tally reads as broken; the other
// three stay hidden until there's something to say.
const counts = computed<TallyItem[]>(() => {
    const tally = { running: 0, stopped: 0, unhealthy: 0, updates: 0 };
    for (const resource of resources.value) {
        if (resource.state === `running`) {
            tally.running++;
        } else if (resource.state === `unhealthy`) {
            tally.unhealthy++;
        } else if (resource.state === `stopped`) {
            tally.stopped++;
        }
        if (resource.updateAvailable) {
            tally.updates++;
        }
    }
    // A managed environment is a stack on the computer too; its row replaced the raw one, so it counts here instead.
    for (const environment of boardEnvironments.value) {
        const state = environmentState(environment);
        if (state === `running`) {
            tally.running++;
        } else if (state === `unhealthy`) {
            tally.unhealthy++;
        } else if (state === `stopped`) {
            tally.stopped++;
        }
    }
    return [
        { label: `unhealthy`, value: tally.unhealthy, variant: `danger` },
        { label: `running`, value: tally.running, variant: `success`, always: true },
        { label: `stopped`, value: tally.stopped, variant: `neutral` },
        { label: tally.updates === 1 ? `update available` : `updates available`, value: tally.updates, variant: `info` },
    ];
});

// Host groups, then anything Komodo hasn't placed; an unknown-server resource must still appear on the board.
const UNPLACED = `Not on a server`;
interface ServerGroup {
    readonly label: string;
    readonly server: DeployServer | undefined;
    readonly resources: readonly DeployResource[];
}

const groups = computed<ServerGroup[]>(() => {
    const byServer = new Map<string, DeployResource[]>();
    for (const resource of resources.value) {
        const key = resource.server ?? UNPLACED;
        byServer.set(key, [...(byServer.get(key) ?? []), resource]);
    }
    const known = new Set(servers.value.map((server) => server.name));
    return [
        ...servers.value.map((server) => ({ label: server.name, server, resources: byServer.get(server.name) ?? [] })),
        ...[...byServer.entries()].filter(([name]) => !known.has(name)).map(([name, list]) => ({ label: name, server: undefined, resources: list })),
    ];
});

// A computer's sandboxes, named once below its stacks (sandboxNote.ts), with the way to where they are driven.
const sandboxes = computed(() => (isDevice.value ? sandboxNote(deviceName.value, board.value?.sandboxes) : undefined));

// An empty host gets one row, not a group of its own, or several empty hosts read as walls of "nothing deployed".
const carrying = computed(() => groups.value.filter((group) => group.resources.length > 0));
const idle = computed(() => groups.value.flatMap((group) => (group.resources.length === 0 && group.server !== undefined ? [group.server] : [])));

// What the title row's strips say: a poll that failed under a board still shown, and a Komodo that didn't answer. The
// latter is a warning, not an error: not seeing Komodo isn't the same as it being down, and red would cry wolf on every blip.
const strips = computed<NoticeModel[]>(() => {
    const notices: NoticeModel[] = [];
    if (loaded.value.state === `ready` && loaded.value.refreshError !== undefined) {
        notices.push(noticeOf(loaded.value.refreshError));
    }
    if (board.value !== undefined && !board.value.reachable && isDevice.value) {
        notices.push({
            tone: `warning`,
            title: `Can't read the stacks on ${deviceName.value}`,
            detail: board.value.unreachableReason ?? `Nothing here is current. This is not a report that anything there is down, only that we couldn't ask.`,
            action: { label: `Try again`, run: () => void refetch() },
        });
    } else if (board.value !== undefined && !board.value.reachable) {
        notices.push({
            tone: `warning`,
            title: `Can't reach Komodo at ${board.value.komodoUrl}`,
            detail: board.value.unreachableReason ?? `Nothing here is current. This is not a report that your deployments are down, only that we couldn't ask.`,
            action: { label: `Try again`, run: () => void refetch() },
        });
    }
    // The environments come from the engine rather than the computer: a failure to read them is its own line, and the
    // board's own stacks still show.
    const environmentsLoaded = environments.loaded.value;
    if (isDevice.value && environmentsLoaded.state === `failed`) {
        notices.push({
            tone: `warning`,
            title: `Can't read the managed environments`,
            detail: environmentsLoaded.error,
            action: { label: `Try again`, run: () => void environments.refetch() },
        });
    }
    return notices;
});

// Rows mid-press and the refusals they met, held by presses.ts rather than here and keyed by this connection and what
// was pressed (resource id, repo, incident id, environment): a press outlives the view (the reader leaves while Komodo
// or the engine is still answering), and coming back finds its row still busy, not offering the press again, and its
// refusal still said at the row, not as a page-wide banner. Komodo's own refusal reaches the operator via the daemon's
// BAD_GATEWAY passthrough. Each row's buttons disable without freezing the rest of the board.
const busyOn = (target: string): boolean => isPressing(capability.value, target);
const failureOf = (target: string): string | undefined => pressFailure(capability.value, target);

// What this board started on a computer, newest first per stack and per repo: the row that asked shows how it ended,
// since the press itself only says it started (an action there can outlast any request).
const operations = computed<readonly DeployOperation[]>(() => board.value?.operations ?? []);
const latestFor = (match: (operation: DeployOperation) => boolean): DeployOperation | undefined => operations.value.find(match);
const operationFailure = (stack: string): string | undefined => {
    const latest = latestFor((operation) => operation.stack === stack);
    return latest?.error === undefined ? undefined : `${latest.action === `deploy` ? `The deploy` : `The ${latest.action}`} failed: ${latest.error}`;
};
const rowError = (resource: DeployResource): string | undefined => failureOf(resource.id) ?? (isDevice.value ? operationFailure(resource.name) : undefined);

const runAction = (resource: DeployResource, action: DeployAction): Promise<boolean> =>
    press(capability.value, { busy: resource.id, failure: resource.id }, () => act.mutateAsync({ resource, action }));

// The press opens the agents board at once (`chat.launchAgent`): a card stands in for the agent while the backend reads
// the resource's logs and the sandbox starts the turn, the agent's own card takes over when it answers, and a refusal is
// said on that card, or as a toast once the reader has left the board. The row stays busy meanwhile for a reader who
// comes back, so a second press cannot start a second agent, and the refusal is kept at `key` as well, for a reader back
// here before it answered: the row if the press came from the board, the incident if from the group above it.
const askAgent = (resource: DeployResource, key: string, pick?: AgentRunChoice | undefined): Promise<boolean> => {
    const connection = capability.value;
    return press(connection, { busy: resource.id, failure: key }, () =>
        launchAgent(api, fixCard(connection, resource), () => startFix(connection, { resource, pick })),
    );
};

// Resolves the alert's named resource, when it's on the board, for the incident's fix button. Every stack the computer
// lists, a managed one included, though its row is the environment's.
const resourceFor = (name: string | undefined): DeployResource | undefined =>
    name === undefined ? undefined : allResources.value.find((resource) => resource.name === name);

// A managed environment's presses, keyed by repo and stack: each goes to the backend's engine, a grant to the daemon as
// the person pressing (useEnvironments.ts), and its refusal lands at its row like any other.
const environmentKey = (ref: StackRefWire): string => `environment:${ref.repo}:${ref.stack}`;
const focusedKey = computed(() => (linked.value === undefined ? undefined : environmentKey(linked.value)));
// Granting a stack secrets is the owner's, or Full access's: anyone else is shown what waits on them.
const canGrant = computed(() => {
    const role = api.sandbox.role();
    return role === `owner` || role === `maintainer`;
});
const pressEnvironment = (environment: DeployEnvironmentWire, work: () => Promise<unknown>): Promise<boolean> => {
    const key = environmentKey(environment);
    return press(capability.value, { busy: key, failure: key }, work);
};
const deployEnvironment = (environment: DeployEnvironmentWire) => pressEnvironment(environment, () => environments.deploy.mutateAsync(environment));
const rollbackEnvironment = (environment: DeployEnvironmentWire, to: string | undefined) =>
    pressEnvironment(environment, () => environments.rollback.mutateAsync({ repo: environment.repo, stack: environment.stack, to }));
const promoteEnvironment = (environment: DeployEnvironmentWire, to: string) =>
    pressEnvironment(environment, () => environments.promote.mutateAsync({ repo: environment.repo, from: environment.stack, to }));
const grantEnvironment = (environment: DeployEnvironmentWire) => pressEnvironment(environment, () => environments.grant.mutateAsync(environment));
const revokeEnvironment = (environment: DeployEnvironmentWire) => pressEnvironment(environment, () => environments.revoke.mutateAsync(environment));

// The repo the deploy dialog is open for, on a device board.
const deploying = ref<DeployRepoLink | undefined>(undefined);
const deployOpen = computed<boolean>({
    get: () => deploying.value !== undefined,
    set: (value) => {
        if (!value) {
            deploying.value = undefined;
        }
    },
});
const runDeploy = (input: { repo: string; stack: string }) => deploy.mutateAsync(input);
// A turn on a stack's environment opens the agents board at the press, as a fix does. From the deploy dialog as well as
// a stack's row; the dialog goes with the view as the board opens, and a refusal is the board's card's to say.
const setUpEnvironment = (input: { stack: string; repo?: string | undefined }): Promise<unknown> => {
    const connection = capability.value;
    return launchAgent(api, environmentCard(connection, input.stack), () => startEnvironment(connection, input));
};
const environmentFor = (resource: DeployResource): Promise<boolean> =>
    press(capability.value, { busy: resource.id, failure: resource.id }, () => setUpEnvironment({ stack: resource.name }));

// A repository's link to a stack, busy and refused at its row.
const repoKey = (repo: string): string => `repo:${repo}`;
const setLink = (repo: string, stack: string): Promise<boolean> =>
    press(capability.value, { busy: repoKey(repo), failure: repoKey(repo) }, () => link.mutateAsync({ repo, stack }));
</script>

<template>
    <!-- `scroll="page"`: a report read top-down, with nothing beside it worth keeping a place in. -->
    <SplitView title="Deployments" scroll="page" :scroll-key="capability">
        <template #info>
            <!-- Not drawn from guesses while the first read is in flight: "0 running" would be a claim the list is about to
                 contradict. Absent for a board that never answered, which its body says. -->
            <Await v-if="loaded.state !== `failed`" :of="loaded" imprint="deployments.tally">
                <StatusTally v-if="(board?.reachable && resources.length > 0) || boardEnvironments.length > 0" :items="counts" />
                <template #fallback><StatusTally :skeleton="2" /></template>
            </Await>
        </template>

        <template #actions>
            <!-- The open project, and the way out of it: the same scope every other area narrows by. -->
            <ProjectChip :project="api.workspace.project()" :hidden="projectHidden" noun="repositories" @clear="api.workspace.setProject(undefined)" />
            <!-- Which Komodo, where every other view puts its repository picker; absent over a single connection. -->
            <Picker
                v-if="connections.length > 1"
                :model-value="capability"
                :options="connectionOptions"
                variant="ghost"
                aria-label="Komodo or computer"
                placeholder="Komodo or computer"
                @update:model-value="choose"
            />
            <PageAction v-if="!isDevice && board?.reachable && servers.length > 0" icon="folder" label="Run a sandbox from a host folder" @click="hostStackOpen = true" />
            <PageAction v-if="!isDevice && stacksUrl !== undefined" icon="box" label="Open Komodo stacks" :href="stacksUrl" />
        </template>

        <template v-if="strips.length > 0" #strips>
            <Notice v-for="notice in strips" :key="notice.title" :of="notice" />
        </template>

        <template #detail>
            <!-- Also covers the window before the sandbox handshake unblocks the read; a read that failed outright says so
                 here in the kit's words, with its retry. -->
            <Await :of="loaded" imprint="deployments.board" :label="isDevice ? `Reading the stacks on ${deviceName}` : `Reading this Komodo`">
                <template #fallback>
                    <RowGroup role="status" aria-busy="true">
                        <template #label><span class="skeleton block h-2.5 w-28" aria-hidden="true" /></template>
                        <SkeletonRows :rows="4" lead description control />
                    </RowGroup>
                </template>

                <div class="flex flex-col gap-6">
                    <!-- 1. Only when something is open: its own group, first, headed in the state it reports. -->
                    <RowGroup v-if="worst" :label="openLabel" :tone="openTone">
                        <IncidentRow
                            v-for="incident in open"
                            :key="incident.alert.id"
                            :incident="incident"
                            :resource="resourceFor(incident.alert.resource)"
                            :failure="failureOf(incident.alert.id)"
                            :tier="fixTier"
                            @fix="(resource, pick) => askAgent(resource, incident.alert.id, pick)"
                        />
                    </RowGroup>

                    <!-- 3. The stacks this extension manages on this computer, before its raw ones: what a repository declares. -->
                    <RowGroup v-if="boardEnvironments.length > 0 || manifestErrors.length > 0" label="Environments">
                        <Row
                            v-for="manifestError in manifestErrors"
                            :key="`manifest:${manifestError.repo}`"
                            icon="exclamation-triangle"
                            tone="warning"
                            :title="`${manifestError.repo}: .intentic/stacks.json does not parse`"
                            :description="manifestError.error"
                        />
                        <EnvironmentRow
                            v-for="environment in boardEnvironments"
                            :key="environmentKey(environment)"
                            :environment="environment"
                            :siblings="promotionTargets(environment, allEnvironments)"
                            :busy="busyOn(environmentKey(environment))"
                            :error="failureOf(environmentKey(environment))"
                            :can-grant="canGrant"
                            :focused="focusedKey === environmentKey(environment)"
                            @deploy="deployEnvironment"
                            @rollback="rollbackEnvironment"
                            @promote="promoteEnvironment"
                            @grant="grantEnvironment"
                            @revoke="revokeEnvironment"
                        />
                    </RowGroup>

                    <Notice v-if="emptyReason?.notice" :of="emptyReason.notice" />
                    <p v-else-if="emptyReason?.empty" :class="ui.emptyState(`py-6`)">{{ emptyReason.empty }}</p>

                    <!-- 4. Grouped by host, each headed by its name and its figures. -->
                    <RowGroup v-for="group in carrying" :key="group.label" :label="group.label">
                        <template v-if="group.server" #info>
                            <ServerMeta :server="group.server" />
                        </template>
                        <template v-if="group.server" #actions>
                            <KomodoLink :href="group.server.url" :name="group.server.name" />
                        </template>

                        <ResourceRow
                            v-for="resource in group.resources"
                            :key="resource.id"
                            :capability="capability"
                            :resource="resource"
                            :busy="busyOn(resource.id)"
                            :error="rowError(resource)"
                            :device="isDevice"
                            @act="runAction"
                            @fix="(resource, pick) => askAgent(resource, resource.id, pick)"
                            @environment="environmentFor"
                        />
                    </RowGroup>

                    <!-- The computer's sandboxes: never stacks, so not rows above, but said, with the way to Devices. -->
                    <RowGroup v-if="sandboxes" label="Sandboxes">
                        <Row icon="box" :title="sandboxes.title" :description="sandboxes.description">
                            <template #control>
                                <Button label="Open Devices" size="small" tier="quiet" @click="api.navigate(`/devices`)" />
                            </template>
                        </Row>
                    </RowGroup>

                    <!-- Empty hosts: one shared list, still carrying the state and figures that make an empty box worth knowing. -->
                    <RowGroup v-if="idle.length > 0" label="Hosts with nothing deployed">
                        <Row v-for="server in idle" :key="server.id" icon="server" :title="server.name">
                            <template #control>
                                <div class="flex shrink-0 items-center gap-2">
                                    <ServerMeta :server="server" />
                                    <KomodoLink :href="server.url" :name="server.name" />
                                </div>
                            </template>
                        </Row>
                    </RowGroup>

                    <!-- 5. Setup, not operations; still drawn with no resources, since that's when linking matters most. -->
                    <RowGroup v-if="isDevice && repos.length > 0" label="Repositories">
                        <DeviceRepoRow
                            v-for="repoLink in repos"
                            :key="repoLink.repo"
                            :link="repoLink"
                            :operation="latestFor((operation) => operation.repo === repoLink.repo)"
                            :busy="deploy.isPending.value && deploying?.repo === repoLink.repo"
                            :error="failureOf(repoKey(repoLink.repo))"
                            @deploy="(chosen) => (deploying = chosen)"
                        />
                    </RowGroup>
                    <RowGroup v-else-if="repos.length > 0" label="Repositories">
                        <RepoLinkRow
                            v-for="repoLink in repos"
                            :key="repoLink.repo"
                            :link="repoLink"
                            :stacks="stackNames"
                            :busy="busyOn(repoKey(repoLink.repo))"
                            :error="failureOf(repoKey(repoLink.repo))"
                            @link="setLink"
                        />
                    </RowGroup>
                </div>
            </Await>
        </template>
    </SplitView>
    <HostStackDialog v-model="hostStackOpen" :connection="capability" :servers="servers" :run="runHostStack" />
    <DeployDialog
        v-model="deployOpen"
        :device="deviceName"
        :root="board?.deviceRoot"
        :link="deploying"
        :run="runDeploy"
        :environment="setUpEnvironment"
    />
</template>
