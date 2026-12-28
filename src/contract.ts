import { AgentRunPickSchema } from "@intentic/sandbox-contract/schemas/agent";
import type { FixStanceKind } from "@intentic/sandbox-contract/state/fix-stance";
import { z } from "zod";
import { DeployBySchema, DeployEnvironmentWireSchema, DeployRecordWireSchema, ManifestErrorWireSchema } from "./deploysWire";

// The deployments extension's own wire shapes, shared by its UI and server halves, used by nobody else. Zod only lives
// here: the UI half imports it and must not pull the oRPC contract into the web bundle. Route table for these shapes is
// in server/contract.ts.

// Komodo deployments: the daemon does vendor translation (Komodo's shapes to the flat ones below); the extension layers
// an attention model on top, unit-testable without a daemon. Routes are per-connection; the browser never holds the
// Komodo API key itself.

// Collapses Komodo's ~11 states onto 5; `stopped` is a level only, transitions live in the alert log instead.
export const DeployStateSchema = z.enum(["running", "deploying", "stopped", "unhealthy", "unknown"]);
export type DeployState = z.infer<typeof DeployStateSchema>;

// Stack and deployment share one row type: an operator scanning for what's down wants one list, not two.
const DeployResourceKindSchema = z.enum(["deployment", "stack"]);

// How one service is doing, in the stack's context (the backend decides, since it sees the siblings and the restart
// policy): `up` runs; `starting` waits on its healthcheck or was only created; `failing` is a failing healthcheck, a
// crash loop, a dead container or a crash beside running siblings; `down` should run (a long-running service whose
// siblings run) and does not; `stopped` is down with its whole stack; `done` is a one-off (a migration, a seed) that
// finished; `unknown` is a state this version cannot place.
export const DeployServiceStateSchema = z.enum(["up", "starting", "failing", "down", "stopped", "done", "unknown"]).catch("unknown");
export type DeployServiceState = z.infer<typeof DeployServiceStateSchema>;

// One service inside a stack; rides Komodo's ListStacks response, so expanding a stack needs no extra fetch. Every field
// after `updateAvailable` came with the estate map (2026-12-16) and is optional, so an older backend still parses.
const DeployServiceSchema = z.object({
    name: z.string(),
    image: z.string(),
    updateAvailable: z.boolean(),
    state: DeployServiceStateSchema.optional(),
    // Docker's status prose ("Up 3 hours (healthy)", "Exited (0) 7 days ago"), passed through.
    status: z.string().optional(),
    health: z.enum(["healthy", "unhealthy", "starting"]).optional(),
    // The container's own name: what a shell, its files and its stats address.
    container: z.string().optional(),
    // Published ports as Docker prints them, one per mapping ("0.0.0.0:8080->80/tcp").
    ports: z.array(z.string()).optional(),
    // The restart policy (`no`, `always`, `unless-stopped`, `on-failure`), when the computer's agent reports it.
    restart: z.string().optional(),
    // Epoch ms: up since, while it runs; stopped at, once it does not.
    since: z.number().optional(),
    exitCode: z.number().optional(),
});
export type DeployService = z.infer<typeof DeployServiceSchema>;

export const DeployResourceSchema = z.object({
    kind: DeployResourceKindSchema,
    // Komodo's resource id; action routes address by id since names collide across resource types.
    id: z.string(),
    name: z.string(),
    state: DeployStateSchema,
    // Komodo's own status prose, passed through; more precise than anything composed from the state word.
    status: z.string().optional(),
    // Host it runs on; the view's grouping key. Absent when Komodo hasn't placed the resource yet.
    server: z.string().optional(),
    image: z.string().optional(),
    // On one of the owner's computers: the folder its compose project runs from, as compose recorded it. What tells a
    // repository's own dev stack (`~/repositories/mig`) from a deploy, and both from a sandbox of the same name.
    folder: z.string().optional(),
    // A newer image at the same tag; an opportunity, not a breakage, so it never tones the rail `danger`.
    updateAvailable: z.boolean(),
    // Stacks only; empty when the stack has nothing deployed yet.
    services: z.array(DeployServiceSchema),
    // Device boards: deployed by Intentic into the computer's stacks folder, rather than started there by hand.
    managed: z.boolean().optional(),
    // Device boards: deployed from ANOTHER sandbox, which alone may drive it; this board only reads it.
    ownedElsewhere: z.boolean().optional(),
    // That sandbox's address, as the computer recorded it at the deploy; absent where only "another one" is known.
    ownedBy: z.string().optional(),
    // Epoch ms the stack's newest running service started: "up 4h" on its row.
    since: z.number().optional(),
    // Deep link into Komodo's own UI for this resource, rather than reimplementing it here.
    url: z.string(),
});
export type DeployResource = z.infer<typeof DeployResourceSchema>;

export const DeployServerStateSchema = z.enum(["ok", "unreachable", "disabled"]);
export type DeployServerState = z.infer<typeof DeployServerStateSchema>;

// Host plus its three gauges; ride ListServers' own info.stats, so the strip costs nothing extra.
export const DeployServerSchema = z.object({
    id: z.string(),
    name: z.string(),
    state: DeployServerStateSchema,
    cpuPercent: z.number().optional(),
    memPercent: z.number().optional(),
    diskPercent: z.number().optional(),
    // Device boards (2026-12-16): the computer's room in bytes, from its agent's host stats, so a meter can say
    // "18 of 64 GB" and cut memory per stack; Komodo reports percents only.
    memTotalBytes: z.number().optional(),
    memUsedBytes: z.number().optional(),
    diskTotalBytes: z.number().optional(),
    diskUsedBytes: z.number().optional(),
    url: z.string(),
});
export type DeployServer = z.infer<typeof DeployServerSchema>;

// One alert entry, already timestamped/resolved; `type` keeps Komodo's raw tag so new variants still surface.
export const DeployAlertSchema = z.object({
    id: z.string(),
    type: z.string(),
    level: z.enum(["ok", "warning", "critical"]),
    // Komodo closes an alert once the condition clears; a resolved container-state alert is the recovery.
    resolved: z.boolean(),
    // Epoch ms the incident closed, when known. Legacy alerts keep their original resolution flag alone.
    resolvedAt: z.number().optional(),
    // Epoch ms the alert opened; compared against seenAt so ongoing trouble in one alert doesn't re-badge.
    ts: z.number(),
    // Resource the alert is about, when the variant names one, and the host it runs on.
    resource: z.string().optional(),
    server: z.string().optional(),
    // State transition, on variants that carry one; absent otherwise.
    from: z.string().optional(),
    to: z.string().optional(),
});
export type DeployAlert = z.infer<typeof DeployAlertSchema>;

// Who the API key acts as; Komodo filters lists by permission, so empty could mean no access, not emptiness.
const DeployViewerSchema = z.object({
    username: z.string(),
    // Either of Komodo's admin flags; an admin key sees everything, so its empty board really is empty.
    admin: z.boolean(),
});

// Workspace repo with a compose file, and the Komodo stack it maps to; the daemon suggests, owner confirms.
export const DeployRepoLinkSchema = z.object({
    // Workspace repo dir; the same `repo` key the rest of the app joins on.
    repo: z.string(),
    // Compose project name: the file's `name:` if set, else the repo dir; what `docker compose up` would call it.
    projectName: z.string(),
    // Workspace-relative path of the compose file the name came from, so the UI can say where it looked.
    composePath: z.string(),
    // Stack the owner linked, once they have; absent means unlinked, with `suggestions` as the offer.
    linkedStack: z.string().optional(),
    // Stack names resembling this repo, best first; empty means the UI offers the full list instead.
    suggestions: z.array(z.string()),
});
export type DeployRepoLink = z.infer<typeof DeployRepoLinkSchema>;

// Links a repo to a stack, or clears with empty `stack`; a toggle can't express swapping stacks.
export const DeployLinkParamSchema = z.object({
    capability: z.string(),
    repo: z.string(),
    stack: z.string(),
});

const STANCES = ["working", "needs-you", "ready", "landed", "waiting", "ended"] as const satisfies readonly FixStanceKind[];

// The agent last put on a stack, one per kind, as the sandbox's roster has it now (server/board-agents.ts).
export const DeployAgentSchema = z.object({
    stack: z.string(),
    conversationId: z.string(),
    kind: z.enum(["fix", "environment"]),
    startedAt: z.number(),
    stance: z.enum(STANCES),
    // Still in play: working, waiting on a person, or holding a fix to review.
    ongoing: z.boolean(),
    label: z.string(),
    hint: z.string(),
});
export type DeployAgent = z.infer<typeof DeployAgentSchema>;

// Fields added after this route shipped are optional or defaulted, never required, since browser and daemon can be on
// different commits. Default when the view renders fine without it; optional when absence itself is meaningful.
export const DeployOverviewResponseSchema = z.object({
    // Which kind of estate this board reads: a Komodo the owner runs, or one of their own connected computers, whose
    // compose stacks the daemon relays (no Komodo between). Defaulted, so an answer from before devices reads as Komodo's.
    source: z.enum(["komodo", "device"]).default("komodo"),
    // Komodo's address; empty on a device board, which has no UI of its own to link to.
    komodoUrl: z.string(),
    // Device boards only: where a stack deployed from here lands on that computer (`<deviceRoot>/<stack>`).
    deviceRoot: z.string().optional(),
    // False means Komodo didn't answer; not seeing it isn't the same as it being broken, so never `danger`.
    reachable: z.boolean(),
    // Why it didn't answer, in Komodo's own words; shown instead of a bare "unavailable".
    unreachableReason: z.string().optional(),
    // Absent when Komodo didn't answer or the daemon predates the field; distinct from "the key sees nothing".
    viewer: DeployViewerSchema.optional(),
    // Every workspace repo with a compose file; shown even on an empty board, when linking one matters most.
    repos: z.array(DeployRepoLinkSchema).default([]),
    resources: z.array(DeployResourceSchema),
    servers: z.array(DeployServerSchema),
    // Newest first, resolved and unresolved both; the badge reads only the unresolved half.
    alerts: z.array(DeployAlertSchema),
    // `catch`: rows from another version's backend cost the board its agents, never the board.
    agents: z.array(DeployAgentSchema).default([]).catch([]),
    // Last time the owner opened this connection's view, so the rail needs no second call; absent = never opened.
    seenAt: z.number().optional(),
    // Device boards only: what this board started on that computer and how each ended, newest first. An action there
    // can take minutes (a pull, a build), longer than any request may stay open, so it runs on in the backend and the
    // board reads its outcome here instead of from the press that started it.
    operations: z.array(z.lazy(() => DeployOperationSchema)).default([]),
    // Device boards only: the Intentic sandboxes that computer runs. Never rows here (a sandbox is not a compose stack,
    // and Devices drives it), but named, so a computer running a dozen does not read as one running only its stacks, and
    // a stack named like a sandbox (a repository's dev database) is not taken for it. Absent when the daemon could not say.
    sandboxes: z.array(z.object({ name: z.string(), running: z.boolean() })).optional(),
});
export type DeployOverviewResponse = z.infer<typeof DeployOverviewResponseSchema>;

// Which Komodo connection a call addresses: the capability id, the view's `?connection=`.
export const DeployCapabilityParamSchema = z.object({ capability: z.string() });

// No `write/*` on an existing resource here: it would drift against the desired-state repo; `pull` fetches and deploys in
// one click. The one write is `host-stack` below, which points a stack at a folder the owner put on the server.
export const DeployActionSchema = z.enum(["deploy", "restart", "start", "stop", "pull"]);
export type DeployAction = z.infer<typeof DeployActionSchema>;

export const DeployActionParamSchema = z.object({
    capability: z.string(),
    kind: DeployResourceKindSchema,
    // Komodo's resource id; re-resolved per call so a stale card can't act on something already deleted.
    id: z.string(),
    action: DeployActionSchema,
});

export const DeployLogsParamSchema = z.object({
    capability: z.string(),
    kind: DeployResourceKindSchema,
    id: z.string(),
});

/** The job a board's agent runs as (`contributes.modelRoles`): its place on the model ladder is the owner's. */
export const FIX_JOB = "deployment-fix";

// How the run button puts an agent on a stack: the model picked at its caret (absent falls back to the job's), the verb
// over an earlier attempt, and the booking of a spent allowance's reopen.
const AgentPressSchema = z.object({
    pick: AgentRunPickSchema,
    mode: z.enum(["continue", "start-over"]).optional(),
    sendAt: z.number().int().positive().optional(),
    sendAtReopen: z.boolean().optional(),
});
export type AgentPress = z.infer<typeof AgentPressSchema>;

// `lines` (2026-12-16) are log lines the reader picked: the agent is asked about them first, the stack's tail still beside
// them.
export const DeployFixParamSchema = DeployLogsParamSchema.extend(AgentPressSchema.shape).extend({ lines: z.string().max(20_000).optional() });

// Komodo returns both channels; the view renders them together, newest at the bottom, like a terminal.
export const DeployLogsResponseSchema = z.object({ stdout: z.string(), stderr: z.string() });
export type DeployLogsResponse = z.infer<typeof DeployLogsResponseSchema>;

// The device board's action, log and fix inputs: the Komodo ones with the device in place of the capability. A device
// board shows stacks only, so `kind` is always `stack` there; it stays in the shape so the view sends one body.
export const DeviceActionParamSchema = DeployActionParamSchema.omit({ capability: true }).extend({ device: z.string().min(1) });
export const DeviceLogsParamSchema = DeployLogsParamSchema.omit({ capability: true }).extend({ device: z.string().min(1) });
export const DeviceFixParamSchema = DeployFixParamSchema.omit({ capability: true }).extend({ device: z.string().min(1) });
export const DeviceLinkParamSchema = DeployLinkParamSchema.omit({ capability: true }).extend({ device: z.string().min(1) });

// Opens an isolated conversation seeded with the resource, state, and log tail; Komodo's UI can't do this.
export const DeployFixResponseSchema = z.object({ conversationId: z.string() });
export type DeployFixResponse = z.infer<typeof DeployFixResponseSchema>;

export const DeploySeenResponseSchema = z.object({ seenAt: z.number() });

// One action a device board started: a deploy of a repo, or an op on a stack. `finishedAt` absent is still running.
export const DeployOperationSchema = z.object({
    stack: z.string(),
    // Plain compose deploys have an operation here instead of a managed record's trigger.
    by: DeployBySchema.optional(),
    // `deploy`, or the stack op it ran (`up`, `pull`, `restart`, `start`, `stop`).
    action: z.string(),
    // The workspace repo a deploy packed.
    repo: z.string().optional(),
    startedAt: z.number(),
    finishedAt: z.number().optional(),
    // What the computer refused or failed with, in its own words; absent on success.
    error: z.string().optional(),
    // The commit a deploy carried, once it went.
    commit: z.string().optional(),
});
export type DeployOperation = z.infer<typeof DeployOperationSchema>;

// THE DEVICE BOARD'S OWN ROUTES. A connection is `device:<card id>` in the view's picker and `device/<card id>/…` on the
// wire; everything the Komodo board shows is drawn from the same shapes above, so one view serves both.
export const DEVICE_CONNECTION_PREFIX = "device:";
export const isDeviceConnection = (connection: string): boolean => connection.startsWith(DEVICE_CONNECTION_PREFIX);
export const deviceOf = (connection: string): string => connection.slice(DEVICE_CONNECTION_PREFIX.length);
export const deviceConnection = (device: string): string => `${DEVICE_CONNECTION_PREFIX}${device}`;
// Where one connection's routes live in this extension's namespace: `komodo/<capability>` or `device/<card id>`.
export const connectionRoutes = (connection: string): string =>
    isDeviceConnection(connection) ? `device/${encodeURIComponent(deviceOf(connection))}` : `komodo/${encodeURIComponent(connection)}`;

// A compose project name as Docker accepts one, which is also the folder the stack lives in on the computer.
export const StackNameSchema = z
    .string()
    .regex(/^[a-z0-9][a-z0-9_-]{0,62}$/, "lowercase letters, digits, dash and underscore, starting with a letter or digit");

// A repo's compose project name made into one: what the deploy dialog offers before the owner types anything.
export const stackNameFor = (projectName: string): string => {
    const slug = projectName
        .toLowerCase()
        .replaceAll(/[^a-z0-9_-]+/gu, "-")
        .replaceAll(/^[-_]+|-+$/gu, "")
        .slice(0, 63);
    return slug === "" ? "app" : slug;
};

export const DeviceParamSchema = z.object({ device: z.string().min(1) });
// `glance` is the rail badge's read, once a minute from every open window: the board whole, its stacks from a list read
// within the last minute (server/stack-lists.ts), its sandbox count from one that may be minutes old
// (server/device-daemon.ts).
export const DeviceOverviewParamSchema = DeviceParamSchema.extend({ glance: z.stringbool().optional() });

// Deploys a workspace repo's COMMITTED tree to the device as a stack of this name (created, or replaced in place).
export const DeviceDeployParamSchema = z.object({
    device: z.string().min(1),
    repo: z.string().min(1),
    stack: StackNameSchema,
});
export type DeviceDeployParam = z.infer<typeof DeviceDeployParamSchema>;

export const DeviceDeployResponseSchema = z.object({
    stack: z.string(),
    // The folder it runs from on the computer, and the commit that went.
    path: z.string(),
    commit: z.string(),
});
export type DeviceDeployResponse = z.infer<typeof DeviceDeployResponseSchema>;

// Puts an agent on a stack's environment: which variables its compose file reads, filled from the sandbox's stored
// secrets into the `.env` beside it on the computer, through the secret gates an agent turn has and a button press does not.
export const DeviceEnvironmentParamSchema = z.object({
    device: z.string().min(1),
    stack: StackNameSchema,
    repo: z.string().min(1).optional(),
    ...AgentPressSchema.shape,
});

// The name a host-folder stack gets when the owner leaves it blank, shared so the dialog's placeholder and the server
// agree. `~/.intentic/compose/acme/` → `intentic-acme`; a segment already carrying the prefix keeps it once. Lowercased
// and reduced to Komodo-safe characters, since the name also becomes the compose project name.
const HOST_STACK_PREFIX = "intentic-";
export const defaultStackName = (folder: string): string => {
    const segment = folder.replace(/\/+$/u, "").split("/").at(-1) ?? "";
    const slug = segment
        .toLowerCase()
        .replaceAll(/[^a-z0-9_-]+/gu, "-")
        .replaceAll(/^-+|-+$/gu, "");
    if (slug === "") {
        throw new Error(`can't name a stack after "${folder}": give it a name`);
    }
    return slug.startsWith(HOST_STACK_PREFIX) ? slug : `${HOST_STACK_PREFIX}${slug}`;
};

// "Run a sandbox from a host folder": a folder on a Komodo server's disk (what `ic sandbox compose <slug>` writes)
// becomes a files-on-host stack, created by name, then deployed. An existing stack of that name is updated only when it is
// already a host-folder stack for the same folder on the same server (a redeploy); any other is refused, never repointed.
export const DeployHostStackParamSchema = z.object({
    capability: z.string(),
    // Komodo's server id, chosen from the board's servers.
    server: z.string(),
    // Absolute path on that server.
    folder: z.string(),
    // Absent or blank: `intentic-<last segment of folder>`.
    name: z.string().optional(),
});
export type DeployHostStackParam = z.infer<typeof DeployHostStackParamSchema>;

export const DeployHostStackResponseSchema = z.object({
    stack: z.string(),
    // False when the same host-folder stack already existed and was redeployed.
    created: z.boolean(),
});
export type DeployHostStackResponse = z.infer<typeof DeployHostStackResponseSchema>;

// MANAGED ENVIRONMENTS (deploysWire.ts has the shapes): the stacks the workspace's repositories declare in
// `.intentic/stacks.json`, which this extension's backend deploys (src/server/engine/), keeps history of and rolls
// back. The board reads them and presses deploy, roll back and promote through the backend; a GRANT goes from the
// browser straight to the daemon as the person pressing (POST /stack-grants/grant), since no extension token may grant.
export const EnvironmentsOverviewSchema = z.object({
    environments: z.array(DeployEnvironmentWireSchema).default([]),
    // Stacks manifests that do not parse, per repository, so a broken file shows instead of its stacks vanishing.
    manifestErrors: z.array(ManifestErrorWireSchema).default([]),
});
export type EnvironmentsOverview = z.infer<typeof EnvironmentsOverviewSchema>;

export const EnvironmentHistoryParamSchema = z.object({
    repo: z.string().min(1),
    stack: z.string().min(1),
    limit: z.coerce.number().int().positive().max(200).optional(),
});
export const EnvironmentHistoryResponseSchema = z.object({ records: z.array(DeployRecordWireSchema) });
export type EnvironmentHistoryResponse = z.infer<typeof EnvironmentHistoryResponseSchema>;

// The board's presses: deploy the repository's committed HEAD, roll back (to the record named, else the deploy before
// the current one), promote one stack to another at what it runs. Each answers the record it queued, at once.
export const EnvironmentDeployParamSchema = z.object({ repo: z.string().min(1).max(500), stack: z.string().min(1).max(63) });
export const EnvironmentRollbackParamSchema = EnvironmentDeployParamSchema.extend({ to: z.string().min(1).max(100).optional() });
export const EnvironmentPromoteParamSchema = z.object({ repo: z.string().min(1).max(500), from: z.string().min(1).max(63), to: z.string().min(1).max(63) });
export const EnvironmentAnswerSchema = z.object({ record: DeployRecordWireSchema });
export type EnvironmentAnswer = z.infer<typeof EnvironmentAnswerSchema>;

// INSIDE ONE STACK ON A COMPUTER (2026-12-16): what the estate map's inspector reads of a stack it has open, through the
// daemon's `/system/devices/{id}/stacks/{name}/{stats,config,files,file,diff}` (the machine's `stacks-inspect` feature).
// Every shape is loose where the daemon's is, so a newer field never drops a read. A computer whose agent predates the
// feature answers a refusal that says so, which the inspector shows where the figures would be.
export const DeviceStackParamSchema = z.object({ device: z.string().min(1), stack: StackNameSchema });
// A service of the stack, by its compose name; the machine refuses one that is not the stack's.
export const DeviceServiceParamSchema = DeviceStackParamSchema.extend({ service: z.string().min(1).max(200) });
// An absolute path inside the container.
const ContainerPathSchema = z
    .string()
    .min(1)
    .max(4096)
    .regex(/^\/[^\0]*$/u, "an absolute path inside the container");
export const DeviceFilesParamSchema = DeviceServiceParamSchema.extend({ path: ContainerPathSchema });

export const StackServiceStatsSchema = z.looseObject({
    service: z.string(),
    container: z.string(),
    cpuPercent: z.number(),
    memoryBytes: z.number(),
    memoryLimitBytes: z.number().optional(),
    netRxBytes: z.number().optional(),
    netTxBytes: z.number().optional(),
    blockReadBytes: z.number().optional(),
    blockWriteBytes: z.number().optional(),
    pids: z.number().optional(),
});
export type StackServiceStats = z.infer<typeof StackServiceStatsSchema>;
// One sample of every running service of the stack; `at` is epoch ms on the computer's clock.
export const StackStatsSchema = z.looseObject({ at: z.number(), services: z.array(StackServiceStatsSchema).default([]) });
export type StackStats = z.infer<typeof StackStatsSchema>;

// The compose files as they are on the computer (their `${VAR}` references unfilled), and the NAMES a `.env` beside
// them sets: a value never leaves the computer through this read.
export const StackConfigSchema = z.looseObject({
    files: z.array(z.looseObject({ path: z.string(), text: z.string(), truncated: z.boolean().default(false) })).default([]),
    env: z.array(z.looseObject({ path: z.string(), names: z.array(z.string()).default([]) })).default([]),
});
export type StackConfig = z.infer<typeof StackConfigSchema>;

export const ContainerEntrySchema = z.looseObject({
    name: z.string(),
    kind: z.enum(["file", "dir", "link", "other"]).catch("other"),
    size: z.number().optional(),
    // Epoch ms.
    modifiedAt: z.number().optional(),
    // A link's target.
    target: z.string().optional(),
});
export type ContainerEntry = z.infer<typeof ContainerEntrySchema>;
export const StackFilesSchema = z.looseObject({
    path: z.string(),
    entries: z.array(ContainerEntrySchema).default([]),
    // More entries than one answer carries; the first ones by name are here.
    truncated: z.boolean().default(false),
});
export type StackFiles = z.infer<typeof StackFilesSchema>;
export const StackFileSchema = z.looseObject({
    path: z.string(),
    size: z.number(),
    binary: z.boolean(),
    // Absent on a binary file.
    text: z.string().optional(),
    truncated: z.boolean().default(false),
});
export type StackFile = z.infer<typeof StackFileSchema>;
// What the container changed against its image (`docker diff`): the files a running service wrote, deleted or changed.
export const StackDiffSchema = z.looseObject({
    changes: z.array(z.looseObject({ kind: z.enum(["added", "changed", "deleted"]).catch("changed"), path: z.string() })).default([]),
    truncated: z.boolean().default(false),
});
export type StackDiff = z.infer<typeof StackDiffSchema>;

// WHAT CHANGED, ACROSS THE ESTATE (2026-12-16): every managed deploy record that moved since `since` (epoch ms), every
// stack and computer at once, for the view's list of changes. Newest first, at most `limit`.
export const EnvironmentRecordsParamSchema = z.object({
    since: z.coerce.number().int().nonnegative(),
    limit: z.coerce.number().int().positive().max(2000).optional(),
});
export const EnvironmentRecordsResponseSchema = z.object({ records: z.array(DeployRecordWireSchema) });
export type EnvironmentRecordsResponse = z.infer<typeof EnvironmentRecordsResponseSchema>;

// WHERE A COMMIT TRAVELS (2026-12-16): each repository that declares stacks, as a line of stages from its HEAD, for the
// view's Pipelines. A stage's `from` is the stage before it (the stack its `after` trigger names, else HEAD), `via` how a
// commit gets there, and `behind` how many commits the stage before it has that this one does not run yet: what a
// promotion (or the next deploy) would carry. Absent where git could not say (a commit not fetched, nothing deployed).
export const PipelineStageSchema = z.object({
    stack: z.string(),
    device: z.string(),
    deviceId: z.string().optional(),
    commit: z.string().optional(),
    from: z.string().optional(),
    via: z.enum(["ci", "after", "registry", "manual"]),
    behind: z.number().int().nonnegative().optional(),
});
export type PipelineStage = z.infer<typeof PipelineStageSchema>;
export const PipelineSchema = z.object({
    repo: z.string(),
    // The repository's HEAD as the engine reads it: what a "Deploy HEAD" would carry.
    head: z.object({ commit: z.string(), subject: z.string().optional(), at: z.number().optional() }).optional(),
    stages: z.array(PipelineStageSchema),
});
export type Pipeline = z.infer<typeof PipelineSchema>;
export const PipelinesResponseSchema = z.object({ pipelines: z.array(PipelineSchema).default([]) });
export type PipelinesResponse = z.infer<typeof PipelinesResponseSchema>;
