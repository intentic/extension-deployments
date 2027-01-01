import { errorMessage } from "@intentic/base/errors";
import {
    DaemonRefusal,
    grantDeviceOf,
    type ManagedDeployInputWire,
    type ManagedDeployResultWire,
    type OperationBackWire,
    SANDBOX_PREDATES_MANAGED,
    type WentBackWire,
} from "../../deploysWire.js";
import { type DeploysDaemon, type ManagedOutcome, stackOwner } from "./daemon.js";
import { deviceCan, deviceProblems, resolveDevice, type ResolvedDevice } from "./devices.js";
import { type Git, manifestAt, repoFolder, runGit } from "./git.js";
import { misplacedSecrets, STACKS_MANIFEST_PATH, type StackSpec, stackSecretNames, withDeployFacts } from "./manifest.js";
import { collect, DEVICE_FEATURE_STACKS_OPERATIONS, type Handed, operate, type OperateDeps, PACE, type Pace, type Stood } from "./operations.js";
import type { DeployRecord } from "./records.js";

// ONE ATTEMPT AT ONE DEPLOY RECORD (engine.ts runs them, one per stack at a time): the commit's own manifest, the
// computer it names, the owner's grant for it there, what the computer already runs under that name, and then the
// daemon's managed deploy, which fills the secret references, packs the commit, carries it and waits for health. Every
// step that finds something a person must change answers `refused` in words they can act on, before anything reaches
// the stack; past that, the answer is the machine's. Nothing here writes a record: the engine does, with what this answers.
// (2026-12-31) A computer that can is handed the deploy whole (operations.ts) once every one of those steps has passed, and
// `resumeDeploy` asks after one that an earlier run of this backend handed over.

export interface RunDeps {
    readonly root: string;
    readonly daemon: Pick<DeploysDaemon, "devices" | "grants" | "stacks" | "deployManaged">;
    readonly git?: Git | undefined;
    // Ended when the backend stops: a deploy cut by it is left `running`, for the next start to end as unknown, or to ask
    // the computer for when it was handed over whole.
    readonly lifetime?: AbortSignal | undefined;
    // Whether deploys are handed over whole to a computer that can take them (operations.ts HANDS_OVER).
    readonly handsOver?: boolean | undefined;
    readonly pace?: Pace | undefined;
    readonly now?: (() => number) | undefined;
    readonly log?: ((message: string) => void) | undefined;
}

// What a deploy handed over whole asks the engine for, and tells it while it goes.
export interface Handing {
    // What the computer is to go back to by itself, and the deploy that was; undefined for a stack that does not ask for it.
    readonly back: (deviceId: string, spec: StackSpec) => Promise<{ readonly id: string; readonly to: OperationBackWire } | undefined>;
    // Written down before the first call, so a restart asks for it by its id whatever became of that call.
    readonly opened: (deviceId: string, backTo: string | undefined) => Promise<void>;
    // It is driven from here after all, so a restart will not know how it ended: written down before that call too.
    readonly driven: () => Promise<void>;
    // The computer has it, and needs nobody here to finish it.
    readonly taken: () => void;
    readonly goingBack: (failed: Attempted) => Promise<void>;
}

// How an attempt came out: the fields the record ends with, the stack as its commit declares it (once read), and
// whether the stack is known broken on the machine, the one case a rollback mends. `interrupted`: the backend stopped
// under it, and the record is left as it stands.
export interface Attempted {
    readonly fields: Pick<DeployRecord, "outcome"> &
        Partial<Pick<DeployRecord, "error" | "digests" | "envDigest" | "healthySeconds" | "outputTail" | "secretNames" | "secretMarks" | "deviceId">>;
    readonly spec?: StackSpec | undefined;
    readonly brokenOnMachine: boolean;
    readonly interrupted?: boolean;
    // (2026-12-31) Of a deploy handed over whole: what its record says of the operation once all of it is written ("open" for
    // one that is still to be asked after), how the computer went back by itself, and what lets the computer forget it.
    readonly operation?: DeployRecord["operation"] | "open";
    readonly wentBack?: WentBackWire | undefined;
    readonly letGo?: (() => Promise<void>) | undefined;
}

// The record's caps: an error's head, an output's tail.
const ERROR_MAX = 4000;
const OUTPUT_MAX = 20_000;
export const clipped = (text: string): string => (text.length > ERROR_MAX ? `${text.slice(0, ERROR_MAX - 1)}…` : text);
export const tailOf = (text: string): string => (text.length > OUTPUT_MAX ? text.slice(-OUTPUT_MAX) : text);

const refusedWith = (error: string, spec?: StackSpec, secretNames?: readonly string[], deviceId?: string): Attempted => ({
    fields: {
        outcome: "refused",
        error: clipped(error),
        ...(secretNames === undefined ? {} : { secretNames: [...secretNames] }),
        ...(deviceId === undefined ? {} : { deviceId }),
    },
    spec,
    brokenOnMachine: false,
});

// "A", "A and B", "A, B and C", each quoted.
export const listedNames = (names: readonly string[]): string => {
    const quoted = names.map((name) => `"${name}"`);
    return quoted.length <= 1 ? (quoted[0] ?? "") : `${quoted.slice(0, -1).join(", ")} and ${quoted.at(-1) ?? ""}`;
};

// The stack as the record's commit declares it, or the refusal saying why there is none.
type Declared = { readonly spec: StackSpec } | { readonly refusal: string };
export const declaredAt = async (deps: Pick<RunDeps, "root" | "git">, record: Pick<DeployRecord, "repo" | "stack" | "commit">): Promise<Declared> => {
    const at = `"${record.repo}" at ${record.commit.slice(0, 12)}`;
    let dir: string;
    try {
        dir = await repoFolder(deps.root, record.repo);
    } catch (error) {
        return { refusal: errorMessage(error) };
    }
    const read = await manifestAt(dir, record.commit, deps.git ?? runGit).catch((error: Error) => ({ kind: "broken" as const, error: error.message }));
    if (read.kind === "absent") {
        return { refusal: `${at} has no ${STACKS_MANIFEST_PATH}: nothing there declares "${record.stack}".` };
    }
    if (read.kind === "broken") {
        return { refusal: `${at}: ${read.error}` };
    }
    const spec = read.manifest.stacks.find((declared) => declared.name === record.stack);
    return spec === undefined ? { refusal: `${at} does not declare "${record.stack}" in ${STACKS_MANIFEST_PATH}.` } : { spec };
};

// The computer the manifest names, as the daemon keys it; the name as written when the daemon's list cannot be read, so
// the deploy route itself says what is wrong with it.
const placedOn = async (deps: Pick<RunDeps, "daemon">, spec: StackSpec): Promise<ResolvedDevice | undefined> => {
    try {
        return resolveDevice(spec.device, await deps.daemon.devices());
    } catch {
        return { id: spec.device };
    }
};

// What the computer's stack list says of the stack before anything is sent: owned by another sandbox (refused), or a
// compose project no deploy put there, which the first deploy from here takes over (`adopt`; the machine still refuses
// while any of its containers runs). A list refused is refused in its words; one the link drops fails.
type Listed = { readonly kind: "ok"; readonly unmanaged: boolean } | { readonly kind: "refused" | "failed"; readonly error: string };
const listedOn = async (deps: Pick<RunDeps, "daemon">, id: string, spec: StackSpec): Promise<Listed> => {
    try {
        const found = (await deps.daemon.stacks(id)).stacks.find((stack) => stack.name === spec.name);
        const owner = found === undefined ? undefined : stackOwner(found);
        if (owner !== undefined && !owner.you) {
            return {
                kind: "refused",
                error: `"${spec.name}" on "${spec.device}" was deployed by another sandbox (${owner.sandbox}): only that one may deploy it. Deploy it under another name, or have it taken down there first.`,
            };
        }
        return { kind: "ok", unmanaged: found !== undefined && !found.managed };
    } catch (error) {
        if (error instanceof DaemonRefusal && error.status !== 502 && error.status < 500) {
            return { kind: "refused", error: error.bare ? SANDBOX_PREDATES_MANAGED : error.message };
        }
        return { kind: "failed", error: errorMessage(error) };
    }
};

// The names the grant for this stack on this computer does not cover; undefined when the grants cannot be read (the
// daemon checks them again in any case, and refuses).
const ungrantedOf = async (deps: Pick<RunDeps, "daemon">, record: DeployRecord, id: string, names: readonly string[]): Promise<readonly string[] | "predates" | undefined> => {
    if (names.length === 0) {
        return [];
    }
    try {
        const grant = (await deps.daemon.grants()).find((entry) => entry.repo === record.repo && entry.stack === record.stack && entry.device === grantDeviceOf(id));
        return names.filter((name) => !(grant?.secrets ?? []).includes(name));
    } catch (error) {
        return error instanceof DaemonRefusal && error.bare ? "predates" : undefined;
    }
};

// What `deploy-managed` is sent: each part the stack declares and nothing it does not, the deploy's own facts filled in
// and every secret reference left for the daemon.
const inputOf = (spec: StackSpec, record: DeployRecord, adopt: boolean): ManagedDeployInputWire => {
    const facts = { sha: record.commit, ref: record.ref, stack: spec.name };
    const env = Object.fromEntries(Object.entries(spec.env).map(([key, value]) => [key, withDeployFacts(value, facts)]));
    const registries = spec.registries.map((registry) => ({
        host: withDeployFacts(registry.host, facts),
        username: withDeployFacts(registry.username, facts),
        password: withDeployFacts(registry.password, facts),
    }));
    const hooks = spec.hooks.preDeploy !== undefined || spec.hooks.postDeploy !== undefined ? spec.hooks : undefined;
    const reason = `${record.trigger.kind}${record.trigger.detail === undefined ? "" : `: ${record.trigger.detail}`}`.slice(0, 200);
    return {
        repo: record.repo,
        commit: record.commit,
        ...(spec.compose === undefined ? {} : { composeFile: spec.compose }),
        mode: spec.mode,
        ...(Object.keys(env).length === 0 ? {} : { env }),
        ...(registries.length === 0 ? {} : { registries }),
        ...(hooks === undefined ? {} : { hooks }),
        ...(spec.health === undefined ? {} : { health: spec.health }),
        ...(record.pins === undefined ? {} : { pins: record.pins }),
        ...(adopt ? { adopt: true } : {}),
        reason,
    };
};

// Where a deploy went and what it read, for the answer's fields.
interface Sent {
    readonly id: string;
    readonly spec: StackSpec | undefined;
    readonly secretNames: readonly string[];
}

const cameUp = ({ id, spec, secretNames }: Sent, result: ManagedDeployResultWire): Attempted => ({
    fields: {
        outcome: "succeeded",
        deviceId: id,
        secretNames: result.secretNames.length > 0 ? [...result.secretNames].sort() : [...secretNames],
        ...(Object.keys(result.secretMarks).length === 0 ? {} : { secretMarks: { ...result.secretMarks } }),
        ...(result.digests === undefined ? {} : { digests: result.digests }),
        ...(result.envDigest === undefined ? {} : { envDigest: result.envDigest }),
        ...(result.healthySeconds === undefined ? {} : { healthySeconds: result.healthySeconds }),
        outputTail: tailOf(result.output),
    },
    spec,
    brokenOnMachine: false,
});

const failedWith = ({ id, spec, secretNames }: Sent, error: string, brokenOnMachine: boolean): Attempted => ({
    fields: { outcome: "failed", error: clipped(error), secretNames: [...secretNames], deviceId: id },
    spec,
    brokenOnMachine,
});

// Nobody heard how it ended, so the record says that and not that it failed there.
const unheard = (error: string): string => `${clipped(error).replace(/[.\s]+$/u, "")}. How it ended on the computer is unknown, and it may have come up: check the stack there before you deploy again.`;

const INTERRUPTED: Attempted = { fields: { outcome: "running" }, brokenOnMachine: false, interrupted: true };

// A deploy driven from here, by how the daemon's call ended.
const drivenTo = (deps: RunDeps, sent: Sent, outcome: ManagedOutcome): Attempted => {
    if (deps.lifetime?.aborted === true && outcome.kind !== "deployed") {
        return { ...INTERRUPTED, spec: sent.spec };
    }
    switch (outcome.kind) {
        case "deployed":
            return cameUp(sent, outcome.result);
        case "refused":
            return refusedWith(outcome.predates ? SANDBOX_PREDATES_MANAGED : outcome.error, sent.spec, sent.secretNames, sent.id);
        case "machine":
            return failedWith(sent, outcome.error, true);
        case "lost":
            return failedWith(sent, unheard(outcome.error), false);
    }
};

const NEVER_BEGUN = "The computer stopped before it had begun this deploy, so nothing was changed there: deploy again.";

// How a deploy handed over whole stood when it was last asked after, as an attempt.
const operatedTo = (deps: RunDeps, sent: Sent, stood: Stood, backTo: string | undefined, letGo: () => Promise<void>): Attempted => {
    const operation = (stands: "lost" | "settled"): Attempted["operation"] => ({ stands, ...(backTo === undefined ? {} : { backTo }) });
    switch (stood.kind) {
        case "interrupted":
            return { ...INTERRUPTED, spec: sent.spec };
        case "driven":
            return { ...drivenTo(deps, sent, stood.outcome), operation: operation("settled") };
        case "never":
            return { ...failedWith(sent, stood.error ?? NEVER_BEGUN, false), operation: operation("settled") };
        case "lost":
            return { ...failedWith(sent, unheard(stood.error), false), operation: operation("lost") };
        case "over": {
            const { result } = stood;
            const how = result.operation?.state === "succeeded" ? cameUp(sent, result) : failedWith(sent, result.operation?.error ?? "The deploy failed.", true);
            return { ...how, operation: operation("settled"), wentBack: result.operation?.back, letGo };
        }
    }
};

const operateDeps = (deps: RunDeps): OperateDeps => ({ daemon: deps.daemon, lifetime: deps.lifetime, pace: deps.pace ?? PACE, now: deps.now ?? Date.now, log: deps.log ?? (() => {}) });

// Handed over, or asked after from where it stands, and waited for to its end.
const operatedFrom = async (deps: RunDeps, sent: Sent, record: DeployRecord, first: "start" | "follow", handed: Pick<Handed, "input" | "back">, handing: Pick<Handing, "taken" | "driven" | "goingBack">, backTo: string | undefined, patienceMs?: number) => {
    const whole: Handed = {
        device: sent.id,
        stack: record.stack,
        id: record.id,
        ...handed,
        taken: handing.taken,
        driven: handing.driven,
        goingBack: async (result) => await handing.goingBack(failedWith(sent, result.operation?.error ?? "The deploy failed.", true)),
    };
    const stood = await operate(operateDeps(deps), whole, first, patienceMs);
    return { stood, tried: operatedTo(deps, sent, stood, backTo, async () => await collect(operateDeps(deps), whole)) };
};

// The attempt. `firstHere`: no deploy of this stack from this sandbox has succeeded yet, which is when an unmanaged
// project of its name is taken over rather than refused. `handing`: how the engine hears of a deploy handed over whole;
// without it every deploy is driven from here.
export const attemptDeploy = async (deps: RunDeps, record: DeployRecord, firstHere: boolean, handing?: Handing): Promise<Attempted> => {
    const declared = await declaredAt(deps, record);
    if ("refusal" in declared) {
        return refusedWith(declared.refusal);
    }
    const { spec } = declared;
    const secretNames = stackSecretNames(spec);
    const resolved = await placedOn(deps, spec);
    const problems = deviceProblems(spec.device, resolved);
    if (resolved === undefined || problems.length > 0) {
        return refusedWith(problems.join(" "), spec, undefined, resolved?.id);
    }
    const { id } = resolved;
    const misplaced = misplacedSecrets(spec);
    if (misplaced.length > 0) {
        return refusedWith(misplaced.join(" "), spec, secretNames, id);
    }
    const ungranted = await ungrantedOf(deps, record, id, secretNames);
    if (ungranted === "predates") {
        return refusedWith(SANDBOX_PREDATES_MANAGED, spec, secretNames, id);
    }
    if (ungranted !== undefined && ungranted.length > 0) {
        return refusedWith(
            `${listedNames(ungranted)} ${ungranted.length === 1 ? "is" : "are"} not granted to "${spec.name}" on "${id}": only the owner lets a stack receive a secret (Grant on the Deployments board, or an agent's \`secrets grant-stack ${record.repo} ${spec.name} ${id} ${ungranted.join(" ")}\` asks them on a card).`,
            spec,
            secretNames,
            id,
        );
    }
    const listed = await listedOn(deps, id, spec);
    if (listed.kind !== "ok") {
        return listed.kind === "refused"
            ? refusedWith(listed.error, spec, secretNames, id)
            : { fields: { outcome: "failed", error: clipped(listed.error), deviceId: id }, spec, brokenOnMachine: false };
    }
    const sent: Sent = { id, spec, secretNames };
    const input = inputOf(spec, record, firstHere && listed.unmanaged);
    if (handing === undefined || deviceCan(resolved.row, DEVICE_FEATURE_STACKS_OPERATIONS) !== true) {
        await handing?.driven();
        return drivenTo(deps, sent, await deps.daemon.deployManaged(id, spec.name, input, deps.lifetime));
    }
    const back = await handing.back(id, spec);
    await handing.opened(id, back?.id);
    return (await operatedFrom(deps, sent, record, "start", { input, back: back?.to }, handing, back?.id)).tried;
};

// How long after it was handed over a deploy the computer forgot is handed over again. Past it, whoever pressed Deploy has
// moved on, and what would go now is not what they saw go.
const AGAIN_WITHIN_MS = 60 * 60_000;

/** A deploy an earlier run of this backend handed over, asked for by its id. The computer that has none of it is given it
    again, while it is recent and `again` allows; a computer that cannot be asked is asked again for `patienceMs`. */
export const resumeDeploy = async (deps: RunDeps, record: DeployRecord, firstHere: boolean, handing: Handing, { again, patienceMs }: { readonly again: boolean; readonly patienceMs?: number }): Promise<Attempted> => {
    const start = async (): Promise<Attempted> => await attemptDeploy(deps, record, firstHere, deps.handsOver === true ? handing : undefined);
    if (record.deviceId === undefined && again) {
        // Stopped before the computer was asked for anything at all.
        return await start();
    }
    const declared = await declaredAt(deps, record);
    const spec = "spec" in declared ? declared.spec : undefined;
    const sent: Sent = { id: record.deviceId ?? record.device, spec, secretNames: spec === undefined ? [] : stackSecretNames(spec) };
    // Asking needs no more of the stack than which one it is; the rest only says what to call a secret in what was printed.
    const input = spec === undefined ? { repo: record.repo, commit: record.commit, mode: "images" as const } : inputOf(spec, record, false);
    const { stood, tried } = await operatedFrom(deps, sent, record, "follow", { input }, handing, record.operation?.backTo, patienceMs);
    const now = (deps.now ?? Date.now)();
    if (stood.kind === "never" && again && now - Date.parse(record.startedAt ?? record.queuedAt) < AGAIN_WITHIN_MS) {
        return await start();
    }
    return tried;
};
