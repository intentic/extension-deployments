import { oc } from "@orpc/contract";
import { z } from "zod";
import {
    DeviceActionParamSchema,
    DeviceDeployParamSchema,
    DeviceEnvironmentParamSchema,
    DeviceFilesParamSchema,
    DeviceFixParamSchema,
    DeviceLinkParamSchema,
    DeviceLogsParamSchema,
    DeviceOverviewParamSchema,
    DeviceParamSchema,
    DeviceServiceParamSchema,
    DeviceStackParamSchema,
    DeployActionParamSchema,
    DeployCapabilityParamSchema,
    DeployFixParamSchema,
    DeployFixResponseSchema,
    DeployHostStackParamSchema,
    DeployHostStackResponseSchema,
    DeployLinkParamSchema,
    DeployLogsParamSchema,
    DeployLogsResponseSchema,
    DeployOverviewResponseSchema,
    DeploySeenResponseSchema,
    EnvironmentAnswerSchema,
    EnvironmentDeployParamSchema,
    EnvironmentHistoryParamSchema,
    EnvironmentPromoteParamSchema,
    EnvironmentRecordsParamSchema,
    EnvironmentRecordsResponseSchema,
    EnvironmentRollbackParamSchema,
    EnvironmentHistoryResponseSchema,
    EnvironmentsOverviewSchema,
    PipelinesResponseSchema,
    StackConfigSchema,
    StackDiffSchema,
    StackFileSchema,
    StackFilesSchema,
    StackStatsSchema,
} from "../contract.js";

const OkSchema = z.object({ ok: z.literal(true) });

// The Deployments rail view's whole backend, served from this extension's /x namespace (the daemon proxies, the host
// strips the prefix). Routes are keyed by capability id, since a sandbox can hold more than one Komodo connection; the
// browser never holds the API key.
export const komodoContract = {
    // One fan-out (deployments, stacks, servers, alerts); unreachable resolves `reachable: false`, not a throw.
    overview: oc
        .route({ method: "GET", path: "/komodo/{capability}/overview" })
        .input(DeployCapabilityParamSchema)
        .output(DeployOverviewResponseSchema),
    action: oc.route({ method: "POST", path: "/komodo/{capability}/action" }).input(DeployActionParamSchema).output(OkSchema),
    // Binds a repo to a stack (empty `stack` clears it); the backend suggests by name, the owner confirms.
    link: oc.route({ method: "POST", path: "/komodo/{capability}/link" }).input(DeployLinkParamSchema).output(OkSchema),
    logs: oc.route({ method: "POST", path: "/komodo/{capability}/logs" }).input(DeployLogsParamSchema).output(DeployLogsResponseSchema),
    fix: oc.route({ method: "POST", path: "/komodo/{capability}/fix" }).input(DeployFixParamSchema).output(DeployFixResponseSchema),
    // Creates or repoints a files-on-host stack at a folder on a server, then deploys it.
    hostStack: oc
        .route({ method: "POST", path: "/komodo/{capability}/host-stack" })
        .input(DeployHostStackParamSchema)
        .output(DeployHostStackResponseSchema),
    // Marks this connection read, per capability; backend's own clock, so a skewed browser can't fake it.
    seen: oc.route({ method: "POST", path: "/komodo/{capability}/seen" }).input(DeployCapabilityParamSchema).output(DeploySeenResponseSchema),
};

// The device board's routes: one of the owner's own computers, keyed by its card id, through the daemon's device-stack
// routes. Same answers as the Komodo routes above, so one view draws both. Every press answers at once; what it started
// shows in the overview's `operations`, since a pull or a build outlasts any request.
export const deviceContract = {
    deviceOverview: oc.route({ method: "GET", path: "/device/{device}/overview" }).input(DeviceOverviewParamSchema).output(DeployOverviewResponseSchema),
    deviceAction: oc.route({ method: "POST", path: "/device/{device}/action" }).input(DeviceActionParamSchema).output(OkSchema),
    deviceLink: oc.route({ method: "POST", path: "/device/{device}/link" }).input(DeviceLinkParamSchema).output(OkSchema),
    deviceLogs: oc.route({ method: "POST", path: "/device/{device}/logs" }).input(DeviceLogsParamSchema).output(DeployLogsResponseSchema),
    deviceStats: oc.route({ method: "POST", path: "/device/{device}/stats" }).input(DeviceStackParamSchema).output(StackStatsSchema),
    deviceConfig: oc.route({ method: "POST", path: "/device/{device}/config" }).input(DeviceStackParamSchema).output(StackConfigSchema),
    deviceFiles: oc.route({ method: "POST", path: "/device/{device}/files" }).input(DeviceFilesParamSchema).output(StackFilesSchema),
    deviceFile: oc.route({ method: "POST", path: "/device/{device}/file" }).input(DeviceFilesParamSchema).output(StackFileSchema),
    deviceDiff: oc.route({ method: "POST", path: "/device/{device}/diff" }).input(DeviceServiceParamSchema).output(StackDiffSchema),
    deviceFix: oc.route({ method: "POST", path: "/device/{device}/fix" }).input(DeviceFixParamSchema).output(DeployFixResponseSchema),
    deviceSeen: oc.route({ method: "POST", path: "/device/{device}/seen" }).input(DeviceParamSchema).output(DeploySeenResponseSchema),
    // Packs the repo's committed tree and runs it on the computer as this stack; links the repo to the stack once it went.
    deviceDeploy: oc.route({ method: "POST", path: "/device/{device}/deploy" }).input(DeviceDeployParamSchema).output(OkSchema),
    // Starts an agent turn that fills the stack's `.env` from stored secrets; answers its conversation id.
    deviceEnvironment: oc
        .route({ method: "POST", path: "/device/{device}/environment" })
        .input(DeviceEnvironmentParamSchema)
        .output(DeployFixResponseSchema),
};

// The managed environments, this backend's own engine (engine/): workspace-wide rather than per connection, since each
// device board shows the ones its computer runs. A press answers the record it queued at once; the deploy runs on.
export const environmentsContract = {
    environments: oc.route({ method: "GET", path: "/environments" }).output(EnvironmentsOverviewSchema),
    environmentRecords: oc.route({ method: "GET", path: "/environments/records" }).input(EnvironmentRecordsParamSchema).output(EnvironmentRecordsResponseSchema),
    pipelines: oc.route({ method: "GET", path: "/environments/pipelines" }).output(PipelinesResponseSchema),
    environmentHistory: oc
        .route({ method: "GET", path: "/environments/history" })
        .input(EnvironmentHistoryParamSchema)
        .output(EnvironmentHistoryResponseSchema),
    environmentDeploy: oc.route({ method: "POST", path: "/environments/deploy" }).input(EnvironmentDeployParamSchema).output(EnvironmentAnswerSchema),
    environmentRollback: oc.route({ method: "POST", path: "/environments/rollback" }).input(EnvironmentRollbackParamSchema).output(EnvironmentAnswerSchema),
    environmentPromote: oc.route({ method: "POST", path: "/environments/promote" }).input(EnvironmentPromoteParamSchema).output(EnvironmentAnswerSchema),
};

export const deploymentsContract = { ...komodoContract, ...deviceContract, ...environmentsContract };
