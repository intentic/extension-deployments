import { errorMessage } from "@intentic/base/errors";
import type { ExtensionServerApi, ExtensionServerContext, ServerActivation } from "@intentic/extension-api";
import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { implement, ORPCError } from "@orpc/server";
import { type AgentPress, type DeployResource, deviceConnection, FIX_JOB } from "../contract.js";
import type { DeployBy } from "../deploysWire.js";
import { boardAgents, selectedLogs } from "./board-agents.js";
import { deploymentsContract } from "./contract.js";
import { deviceBoard } from "./device-board.js";
import { daemonDevices } from "./device-daemon.js";
import { deviceOperations } from "./device-operations.js";
import { backendDeploys } from "./engine/index.js";
import { recordsSince } from "./engine/records.js";
import { discoverRepoDirs, readFileOrUndefined } from "./discover.js";
import { type FetchFn, komodoClient, type KomodoConnection } from "./komodo-client.js";
import { HostStackConflict, planHostStack, runFromHostFolder } from "./komodo-host-stack.js";
import { deployAlerts, deploymentResource, serverEntry, stackResource } from "./komodo-overview.js";
import { repoLinks } from "./komodo-repos.js";
import { komodoDoc, komodoStore } from "./komodo-store.js";
import { nativeDoc, nativeStore } from "./native-store.js";
import { stackLists } from "./stack-lists.js";
import { deploymentTools, type EnvironmentsService } from "./tools.js";
import { plainText } from "@intentic/base/plain-text";

// Deployments backend for one connected komodo capability. The credential never reaches the browser: the backend reads
// it through the daemon's connection route and dials Komodo from inside the sandbox. The two halves fail differently,
// on purpose:
// overview degrades: an unreachable Komodo resolves `reachable: false`, rendered as a state, not an error
// actions propagate: a refused action becomes a BAD_GATEWAY carrying Komodo's own words

// Inline log tail length; Komodo caps at 5000, 200 is enough to see a crash without a huge response.
const LOG_TAIL = 200;
// Log tail bytes sent into a fix conversation: enough to see the error, small enough to stay about fixing.
const FIX_LOG_BYTES = 24_000;

const upstream = async <T>(action: Promise<T>): Promise<T> => {
    try {
        return await action;
    } catch (error) {
        throw new ORPCError("BAD_GATEWAY", { message: errorMessage(error) });
    }
};

// Komodo operation per action and kind; `pull` is the only composite, pull then deploy in order.
const OPERATIONS = {
    deployment: {
        deploy: ["Deploy"],
        restart: ["RestartDeployment"],
        start: ["StartDeployment"],
        stop: ["StopDeployment"],
        pull: ["PullDeployment", "Deploy"],
    },
    stack: {
        deploy: ["DeployStack"],
        restart: ["RestartStack"],
        start: ["StartStack"],
        stop: ["StopStack"],
        pull: ["PullStack", "DeployStack"],
    },
} as const;

// What a press from the board says started it: the backend sees its own token, not the person behind the board.
const BOARD = "from the Deployments board";

const pressOf = ({ pick, mode, sendAt, sendAtReopen }: AgentPress): AgentPress => ({ pick, mode, sendAt, sendAtReopen });

// The browser's own origin, from a request the board made: what a link back to this board is built on.
const originOf = (request: Request): string | undefined => {
    const origin = request.headers.get("origin");
    if (origin === null || !URL.canParse(origin)) {
        return undefined;
    }
    const url = new URL(origin);
    return url.protocol === "https:" || url.protocol === "http:" ? url.origin : undefined;
};

export const activateServer = (api: ExtensionServerApi, _context: ExtensionServerContext, fetchFn: FetchFn = fetch): ServerActivation => {
    // Each handler is handed the request it answers, for who pressed (`api.caller`): a turn a button starts is theirs.
    const i = implement(deploymentsContract).$context<{ readonly request: Request }>();
    // Ended by `deactivate`: every wait a tool holds on a deploy stops with it, and its timer with it.
    const lifetime = new AbortController();
    const store = komodoStore(komodoDoc(api));
    const scan = { root: api.workspaceRoot, read: readFileOrUndefined };
    const repoDirs = () => discoverRepoDirs(api.workspaceRoot);
    // The badge's reads and the monitor's are the same lists of the same computers.
    const lists = stackLists();
    const devices = daemonDevices(api, Date.now, lists);
    // The address the board was last opened at: the base of the link a forge's deployment points back to.
    let boardOrigin: string | undefined;
    const deploys = backendDeploys(api, lifetime.signal, () => boardOrigin, lists);
    // The managed environments as the board and the agent's tools reach them: the engine's own calls.
    const environmentsFor = (by: DeployBy): EnvironmentsService => ({
        environments: () => deploys.environments(),
        history: (ref, limit) => deploys.engine.history(ref, limit),
        deploy: (request) =>
            deploys.engine.enqueue({
                repo: request.repo,
                stack: request.stack,
                commit: request.commit,
                trigger: { kind: "manual", by, ...(request.reason === undefined ? {} : { detail: request.reason.slice(0, 300) }) },
            }),
        rollback: (request) => deploys.engine.rollback({ repo: request.repo, stack: request.stack, to: request.to }, request.reason, by),
        promote: (request) => deploys.engine.promote(request.repo, request.from, request.to, request.reason, by),
        settled: (id, signal) => deploys.engine.settled(id, signal),
    });
    const environments = environmentsFor("person");
    // No `owed`: a stack's state and logs are somebody else's words, so nothing starts without a press.
    const desk = api.problems.source({ job: FIX_JOB });
    const agents = boardAgents(desk, {
        roster: async () => (await api.daemon.rpc.agents.list()).agents,
        log: api.log,
    });
    // Recovery and the watch start once activation answers; deactivation waits for them.
    const started = deploys.start().catch((error: unknown) => api.log(`deploys: the engine did not start: ${errorMessage(error)}`));
    const board = deviceBoard({
        daemon: devices,
        store,
        agents,
        log: api.log,
        memory: nativeStore(nativeDoc(api)),
        operations: deviceOperations({ hold: (label) => api.work.hold(label) }),
        scan,
        repoDirs,
    });

    // Resolved per call so a rotated key applies immediately. Kind and provider are re-checked here, since the route
    // hands back whatever capability the id names, and a non-Komodo one holds someone else's credential.
    const connect = async (capability: string): Promise<KomodoConnection> => {
        // The daemon's refusal is kept for the message: it serves a connection only to the extension that contributes
        // its card, and a bare "not connected" hid that the last time the card moved.
        let refusal: string | undefined;
        const connection = await api.daemon
            .json<{ kind: string; config: Record<string, string | undefined> }>(`/capabilities/${encodeURIComponent(capability)}/connection`)
            .catch((error: unknown) => {
                refusal = errorMessage(error);
                return undefined;
            });
        const { provider, url, apiKey, apiSecret } = connection?.config ?? {};
        if (connection?.kind !== "cli" || provider !== "komodo" || url === undefined || apiKey === undefined || apiSecret === undefined) {
            const why = refusal === undefined ? "" : ` (${refusal})`;
            throw new ORPCError("NOT_FOUND", { message: `no connected Komodo capability "${capability}"${why}` });
        }
        return { capability, baseUrl: url.replace(/\/+$/, ""), apiKey, apiSecret };
    };

    // Re-resolves per call rather than trusting the id a card rendered with, so a stale card can't act on something
    // deleted or renamed. Also hands every action and the fix prompt the resource's live name and state for free.
    const resolve = async (capability: string, kind: "deployment" | "stack", id: string): Promise<[KomodoConnection, DeployResource]> => {
        const connection = await connect(capability);
        const client = komodoClient(connection, fetchFn);
        const resources =
            kind === "stack"
                ? (await upstream(client.listStacks())).map((item) => stackResource(connection.baseUrl, item))
                : (await upstream(client.listDeployments())).map((item) => deploymentResource(connection.baseUrl, item));
        const resource = resources.find((candidate) => candidate.id === id);
        if (resource === undefined) {
            throw new ORPCError("NOT_FOUND", { message: `Komodo has no ${kind} "${id}" any more` });
        }
        return [connection, resource];
    };

    const router = i.router({
        overview: i.overview.handler(async ({ input }) => {
            const connection = await connect(input.capability);
            const client = komodoClient(connection, fetchFn);
            // Computed outside the try, so it survives an unreachable Komodo (with no suggestions, since there are no
            // stack names to draw from): a repo with nothing linked yet is exactly when the owner needs to see this
            // section most.
            const { links, ...rememberedBoard } = await store.overview(input.capability);
            const dirs = await repoDirs();
            try {
                // One fan-out: five independent reads in parallel, so one slow call bounds the response, not the sum.
                const [viewer, deployments, stacks, servers, alerts] = await Promise.all([
                    client.whoami(),
                    client.listDeployments(),
                    client.listStacks(),
                    client.listServers(),
                    client.listAlerts(),
                ]);
                return {
                    komodoUrl: connection.baseUrl,
                    reachable: true,
                    viewer,
                    repos: await repoLinks(
                        scan,
                        dirs,
                        stacks.map((item) => item.name),
                        links,
                    ),
                    resources: [
                        ...stacks.map((item) => stackResource(connection.baseUrl, item)),
                        ...deployments.map((item) => deploymentResource(connection.baseUrl, item)),
                    ],
                    servers: servers.map((item) => serverEntry(connection.baseUrl, item)),
                    alerts: deployAlerts(alerts),
                    agents: await agents.on(input.capability, [...stacks, ...deployments].map((item) => item.name)),
                    ...rememberedBoard,
                };
            } catch (error) {
                // Degrades, doesn't throw: an unreachable Komodo can only say so by still rendering the view.
                const reason = errorMessage(error);
                api.log(`overview unreachable for "${input.capability}": ${reason}`);
                return {
                    komodoUrl: connection.baseUrl,
                    reachable: false,
                    unreachableReason: reason,
                    repos: await repoLinks(scan, dirs, [], links),
                    resources: [],
                    servers: [],
                    alerts: [],
                    agents: await agents.on(input.capability, Object.values(links)),
                    ...rememberedBoard,
                };
            }
        }),
        link: i.link.handler(async ({ input }) => {
            await store.link(input.capability, input.repo, input.stack);
            return { ok: true as const };
        }),
        // Backend's clock, not the browser's, or a fast client clock could stamp itself past breakages that haven't
        // happened yet.
        seen: i.seen.handler(async ({ input }) => {
            const at = Date.now();
            await store.markSeen(input.capability, at);
            return { seenAt: at };
        }),
        action: i.action.handler(async ({ input }) => {
            const [connection, resource] = await resolve(input.capability, input.kind, input.id);
            const client = komodoClient(connection, fetchFn);
            // `pull`'s two operations run in order to avoid racing the image; the param key is `deployment` or `stack`.
            for (const operation of OPERATIONS[input.kind][input.action]) {
                await upstream(client.execute(operation, { [input.kind]: resource.name }));
            }
            return { ok: true as const };
        }),
        hostStack: i.hostStack.handler(async ({ input }) => {
            // Checked before Komodo is dialled: a relative path is the owner's to fix, not Komodo's refusal.
            let plan;
            try {
                plan = planHostStack(input);
            } catch (error) {
                throw new ORPCError("BAD_REQUEST", { message: errorMessage(error) });
            }
            const connection = await connect(input.capability);
            try {
                return await runFromHostFolder(komodoClient(connection, fetchFn), plan);
            } catch (error) {
                // A name already taken by another stack is the owner's to resolve, not a Komodo failure.
                throw error instanceof HostStackConflict
                    ? new ORPCError("CONFLICT", { message: error.message })
                    : new ORPCError("BAD_GATEWAY", { message: errorMessage(error) });
            }
        }),
        logs: i.logs.handler(async ({ input }) => {
            const [connection, resource] = await resolve(input.capability, input.kind, input.id);
            return upstream(komodoClient(connection, fetchFn).logs(input.kind, resource.name, LOG_TAIL));
        }),
        fix: i.fix.handler(async ({ input, context }) => {
            const [connection, resource] = await resolve(input.capability, input.kind, input.id);
            // Best-effort: the broken resource is often the one whose logs can't be read; still worth starting the
            // turn.
            const log = await komodoClient(connection, fetchFn)
                .logs(input.kind, resource.name, LOG_TAIL)
                .catch(() => ({ stdout: "", stderr: "" }));
            // Reduced to plain text before the cap, so the byte budget buys failure detail, not terminal escape codes.
            const tail = plainText(`${log.stdout}\n${log.stderr}`).trim().slice(-FIX_LOG_BYTES);
            const where = resource.server === undefined ? "" : ` on ${resource.server}`;
            const state = `The Komodo ${input.kind} "${resource.name}"${where} is ${resource.state}${resource.status === undefined ? "" : ` (${resource.status})`}`;
            const logTail = tail === "" ? [] : [`--- container log tail ---\n${tail}`];
            const prompt = [
                ...selectedLogs(input.lines),
                `${state}. Investigate and fix it.`,
                `Its image is ${resource.image ?? "not recorded"}. Komodo is at ${connection.baseUrl} and you have it as a capability: use it to read state and logs, and to redeploy once you have a fix.`,
                `Find the cause in this workspace's source where it is a code or config problem, fix it there, and say plainly when the cause is outside the workspace (a bad env var, a full disk, an unreachable dependency) rather than inventing a code change. You are in an isolated worktree: commit your fix and it goes through review.`,
                ...logTail,
            ].join("\n\n");
            return agents.start({
                connection: input.capability,
                stack: resource.name,
                kind: "fix",
                title: `Fix deployment: ${resource.name}`,
                prompt,
                nudge: [...selectedLogs(input.lines), `${state} now. Carry on with fixing it.`, ...logTail].join("\n\n"),
                pressedBy: api.caller(context.request),
                press: pressOf(input),
            });
        }),
        // One of the owner's own computers, through the daemon's device-stack routes (device-board.ts).
        deviceOverview: i.deviceOverview.handler(({ input }) => board.overview(input.device, { glance: input.glance })),
        deviceAction: i.deviceAction.handler(({ input }) => board.action(input.device, input.id, input.action)),
        deviceLink: i.deviceLink.handler(async ({ input }) => {
            await store.link(deviceConnection(input.device), input.repo, input.stack);
            return { ok: true as const };
        }),
        deviceLogs: i.deviceLogs.handler(({ input }) => board.logs(input.device, input.id)),
        deviceStats: i.deviceStats.handler(({ input }) => board.stats(input.device, input.stack)),
        deviceConfig: i.deviceConfig.handler(({ input }) => board.config(input.device, input.stack)),
        deviceFiles: i.deviceFiles.handler(({ input }) => board.files(input.device, input.stack, input.service, input.path)),
        deviceFile: i.deviceFile.handler(({ input }) => board.file(input.device, input.stack, input.service, input.path)),
        deviceDiff: i.deviceDiff.handler(({ input }) => board.diff(input.device, input.stack, input.service)),
        // A managed environment's stack is fixed and shipped through its repository's manifest, not as a plain stack.
        deviceFix: i.deviceFix.handler(async ({ input, context }) => {
            const managed = await deploys
                .environments()
                .then((read) => read.environments.find((environment) => environment.deviceId === input.device && environment.stack === input.id)?.repo)
                // allow(silent-catch): a workspace whose manifests cannot be read now has no managed stack to point the fix at
                .catch(() => undefined);
            return board.fix(input.device, input.id, { managed, lines: input.lines, by: api.caller(context.request), press: pressOf(input) });
        }),
        deviceSeen: i.deviceSeen.handler(async ({ input }) => {
            const at = Date.now();
            await store.markSeen(deviceConnection(input.device), at);
            return { seenAt: at };
        }),
        deviceDeploy: i.deviceDeploy.handler(({ input }) => board.deploy(input.device, input.repo, input.stack)),
        deviceEnvironment: i.deviceEnvironment.handler(({ input, context }) =>
            board.environment(input.device, input.stack, { repo: input.repo, by: api.caller(context.request), press: pressOf(input) }),
        ),
        // The managed environments (engine/): read, and pressed, through this backend's own engine.
        environments: i.environments.handler(async () => {
            try {
                const read = await deploys.environments();
                return { environments: read.environments, manifestErrors: read.manifestErrors };
            } catch (error) {
                throw new ORPCError("BAD_GATEWAY", { message: errorMessage(error) });
            }
        }),
        environmentHistory: i.environmentHistory.handler(async ({ input }) => ({
            records: [...(await deploys.engine.history({ repo: input.repo, stack: input.stack }, input.limit))],
        })),
        environmentRecords: i.environmentRecords.handler(async ({ input }) => ({
            records: recordsSince(await deploys.engine.records(), input.since, input.limit),
        })),
        pipelines: i.pipelines.handler(() => upstream(deploys.pipelines())),
        environmentDeploy: i.environmentDeploy.handler(async ({ input }) => ({
            record: await environments.deploy({ repo: input.repo, stack: input.stack, reason: BOARD }),
        })),
        environmentRollback: i.environmentRollback.handler(async ({ input }) => ({
            record: await environments.rollback({ repo: input.repo, stack: input.stack, to: input.to, reason: BOARD }),
        })),
        environmentPromote: i.environmentPromote.handler(async ({ input }) => ({
            record: await environments.promote({ repo: input.repo, from: input.from, to: input.to, reason: BOARD }),
        })),
    });

    // The agent's `deployments` server (tools.ts): what lets a fix turn deploy its fix.
    api.tools.serve(() => deploymentTools({ board, daemon: devices, environments: environmentsFor("agent"), store, scan, repoDirs, lifetime: lifetime.signal }));

    const handler = new OpenAPIHandler(router);
    api.routes.mount(async (request) => {
        boardOrigin = originOf(request) ?? boardOrigin;
        const { matched, response } = await handler.handle(request, { prefix: "/", context: { request } });
        return matched ? response : undefined;
    });

    // Lets the host reload this extension alone (a rebuild, an update, a toggle) rather than restarting every backend.
    return {
        deactivate: async () => {
            lifetime.abort();
            desk.dispose();
            await started;
            await deploys.stop();
        },
    };
};
