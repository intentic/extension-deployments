import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type FakeExtension, fakeExtensionApi } from "@intentic/extension-api/testing";
import { afterEach, describe, expect, test } from "vitest";
import manifest from "../../intentic-extension.json";
import { DeployOverviewResponseSchema, EnvironmentAnswerSchema, EnvironmentRecordsResponseSchema, EnvironmentsOverviewSchema, PipelinesResponseSchema } from "../contract.js";
import { eventually, fakeDaemon, type FakeDaemon, refusal, stackRepo } from "./engine/engine.testing.js";
import * as server from "./server.js";

// The backend on the real backend api, with the daemon stood in for: every call it makes is judged by the manifest's
// `permissions.daemon` (and its `contributes.listener` for the events it dispatches) exactly as the daemon's grant
// judges it, so a route the code reaches and the manifest forgot fails here. The engine is the backend's own; the
// daemon answers only its primitives (engine/engine.testing.ts).

let fake: FakeExtension | undefined;
afterEach(async () => {
    // Let the monitor finish its initial pass before the fake removes the state directory.
    await fake?.deactivate();
    await fake?.dispose();
    fake = undefined;
});

// The fake api hands the daemon a Request; the engine's fake daemon takes a path and an init.
const served =
    (daemon: FakeDaemon) =>
    async (request: Request): Promise<Response | undefined> => {
        const url = new URL(request.url);
        const body = request.method === "GET" ? undefined : await request.text();
        return daemon.request(`${url.pathname}${url.search}`, { method: request.method, headers: request.headers, ...(body === undefined || body === "" ? {} : { body }) });
    };

const start = async (daemon: FakeDaemon, setup?: (root: string) => Promise<void>, komodo?: typeof fetch): Promise<FakeExtension> => {
    // Who it is and how far it reaches: the parts of the manifest the fake judges by.
    fake = await fakeExtensionApi({
        manifest: { publisher: manifest.publisher, name: manifest.name, permissions: manifest.permissions, contributes: { listener: manifest.contributes.listener } },
        daemon: served(daemon),
    });
    await mkdir(join(fake.api.workspaceRoot, "notes", ".git"), { recursive: true });
    await setup?.(fake.api.workspaceRoot);
    if (komodo === undefined) {
        await fake.activate(server);
    } else {
        // The published host fake predates caller(). These presses start on the extension's own token.
        await fake.activate({
            activateServer: (api, context) => {
                const host = { ...api, caller: () => undefined };
                return server.activateServer(host, context, komodo);
            },
        });
    }
    return fake;
};

const PRODUCTION = { name: "production", device: "rog", env: { API_TOKEN: "{{secret:API_TOKEN}}" } };

const post = (extension: FakeExtension, path: string, body: unknown) =>
    extension.route(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

const overview = async (extension: FakeExtension, connection: string) =>
    DeployOverviewResponseSchema.parse(await (await extension.route(`${connection}/overview`)).json());

describe("device reads", () => {
    test("host stats add memory and disk to the computer, and missing stats do not cost the stack list", async () => {
        const daemon = fakeDaemon({
            hostStats: (device) => {
                if (device === "older") {
                    throw new Error("this machine has no host-stats");
                }
                return { disks: [{ path: "/var", totalBytes: 500, freeBytes: 100 }], memory: { totalBytes: 400, availableBytes: 300 } };
            },
        });
        const extension = await start(daemon);
        expect((await overview(extension, "device/rog")).servers).toMatchObject([
            { state: "ok", memTotalBytes: 400, memUsedBytes: 100, memPercent: 25, diskTotalBytes: 500, diskUsedBytes: 400, diskPercent: 80 },
        ]);
        expect((await overview(extension, "device/older")).servers).toEqual([{ state: "ok", id: "older", name: "older", url: "" }]);
    });

    test("the five inspector reads are granted GETs, with the original service and path", async () => {
        const service = "web+api";
        const path = "/data/a + b & c?#.txt";
        const cases = [
            ["stats", {}, { at: 123, services: [{ service, container: "web-1", cpuPercent: 1.2, memoryBytes: 20 }] }],
            ["config", {}, { files: [{ path: "compose.yaml", text: "services: {}", truncated: false }], env: [{ path: ".env", names: ["TOKEN"] }] }],
            ["files", { service, path }, { path, entries: [{ kind: "file", name: "test" }], truncated: true }],
            ["file", { service, path }, { path, size: 2, binary: false, text: "ok", truncated: false }],
            ["diff", { service }, { changes: [{ path, kind: "added" }], truncated: false }],
        ] as const;
        const daemon = fakeDaemon({ other: (call) => Response.json(cases.find(([name]) => call.path.endsWith(`/${name}`))?.[2] ?? {}) });
        const extension = await start(daemon);
        for (const [name, query, answer] of cases) {
            const response = await post(extension, `device/rog/${name}`, { stack: "web", ...query });
            expect(response.status).toBe(200);
            expect(await response.json()).toEqual(answer);
            expect(daemon.calls.at(-1)).toMatchObject({ method: "GET", path: `/system/devices/rog/stacks/web/${name}`, query });
        }
        expect(extension.calls.every(({ admitted }) => admitted)).toBe(true);
    });

    test.each([
        ["stats", 409, "Update the computer's agent first."],
        ["config", 403, "Run commands is off on rog."],
        ["diff", 403, "Another sandbox owns this stack."],
    ] as const)("a refused %s read reaches the board in the daemon's words", async (name, status, message) => {
        const extension = await start(fakeDaemon({ other: () => refusal(status, message) }));
        const response = await post(extension, `device/rog/${name}`, { stack: "web", service: "db" });
        expect(response.status).toBe(502);
        expect(await response.json()).toMatchObject({ message });
    });

    test("an invalid stack name or relative container path never reaches the daemon", async () => {
        const daemon = fakeDaemon();
        const extension = await start(daemon);
        expect((await post(extension, "device/rog/file", { stack: "web", service: "db", path: "relative" })).status).toBe(400);
        expect((await post(extension, "device/rog/stats", { stack: "../web" })).status).toBe(400);
        expect(daemon.calls).toEqual([]);
    });

    test("the agent's plain compose deploy has an attributed operation, with no managed record", async () => {
        const answer = { stack: "notes", path: "/srv/notes", commit: "a".repeat(40), output: "Started" };
        const daemon = fakeDaemon({ other: () => Response.json(answer) });
        const extension = await start(daemon, (root) => writeFile(join(root, "notes", "compose.yaml"), "services: {}\n"));
        await extension.callTool("deploy_to_device", { repo: "notes", stack: "notes", device: "rog" });
        expect((await overview(extension, "device/rog")).operations).toMatchObject([{ stack: "notes", by: "agent", commit: answer.commit }]);
        expect(await (await extension.route("environments/records?since=0")).json()).toEqual({ records: [] });
    });
});

describe("the board's agents", () => {
    test("both fixes lead with the selected lines and keep their tails, with each turn on its own connection", async () => {
        const daemon = fakeDaemon({
            stacks: () => [{ name: "web", status: "running(1)", managed: false, sandbox: false, services: [], configFiles: [] }],
            other: ({ path }) => {
                if (path.endsWith("/connection")) {
                    return Response.json({ kind: "cli", config: { provider: "komodo", url: "https://komodo.example", apiKey: "test", apiSecret: "test" } });
                }
                return Response.json(path.endsWith("/logs") ? { text: "device tail" } : {});
            },
        });
        const extension = await start(daemon, undefined, async (input) => {
            const path = new URL(String(input)).pathname;
            if (path.endsWith("/ListStacks")) {
                return Response.json([{ id: "s1", name: "web", info: { state: "running" } }]);
            }
            if (path.endsWith("/GetStackLog")) {
                return Response.json({ stderr: "komodo tail" });
            }
            return Response.json([]);
        });
        const lines = "first error\n```\nsecond error";
        const komodo = await post(extension, "komodo/prod/fix", { id: "s1", kind: "stack", lines });
        const device = await post(extension, "device/rog/fix", { id: "web", kind: "stack", lines });
        const environment = await post(extension, "device/rog/environment", { stack: "web" });
        const prompts = daemon.calls.filter(({ path }) => path === "/agent").map(({ body }) => (body as { prompt: string }).prompt);
        expect(prompts).toHaveLength(3);
        for (const [index, tail] of ["komodo tail", "device tail"].entries()) {
            const prompt = prompts[index] ?? "";
            expect(prompt).toContain(["", "````", lines, "````", ""].join("\n"));
            expect(prompt.indexOf(lines)).toBeLessThan(prompt.indexOf(tail));
        }
        const mark = async (response: Response, kind: string) => {
            expect(response.status).toBe(200);
            return { stack: "web", kind, ...(await response.json()), startedAt: expect.any(Number) };
        };
        expect((await overview(extension, "device/rog")).agents).toEqual([await mark(environment, "environment"), await mark(device, "fix")]);
        expect((await overview(extension, "komodo/prod")).agents).toEqual([await mark(komodo, "fix")]);
        expect((await overview(extension, "device/other")).agents).toEqual([]);
    });
});

describe("the backend's managed environments", () => {
    test("a workspace whose repositories declare no stacks asks the daemon nothing", async () => {
        const daemon = fakeDaemon();
        const extension = await start(daemon, async (root) => {
            // A manifest in the working tree, never committed, declares nothing: manifests are read off HEAD.
            await mkdir(join(root, "shop", ".intentic"), { recursive: true });
            await writeFile(join(root, "shop", ".intentic", "stacks.json"), JSON.stringify({ stacks: [PRODUCTION] }));
        });
        const response = await extension.route("environments");
        expect(response.status).toBe(200);
        expect(EnvironmentsOverviewSchema.parse(await response.json())).toEqual({ environments: [], manifestErrors: [] });
        expect(extension.calls).toEqual([]);
    });

    test("the engine's environments and history come through, with what the owner has not granted", async () => {
        const daemon = fakeDaemon();
        const extension = await start(daemon, async (root) => {
            await stackRepo(root, "shop", [PRODUCTION]);
        });
        const overview = EnvironmentsOverviewSchema.parse(await (await extension.route("environments")).json());
        expect(overview.environments).toMatchObject([{ repo: "shop", stack: "production", device: "rog", deviceId: "rog", secrets: ["API_TOKEN"], ungranted: ["API_TOKEN"] }]);
        const history = (await (await extension.route("environments/history?repo=shop&stack=production&limit=25")).json()) as { records: unknown[] };
        expect(history.records).toEqual([]);
        expect(extension.calls.every((entry) => entry.admitted)).toBe(true);
    });

    test("a board press queues a deploy that reaches deploy-managed, and its end is dispatched to the extension's own listener", async () => {
        const daemon = fakeDaemon();
        daemon.grant("shop", "production", "rog", ["API_TOKEN"]);
        const extension = await start(daemon, async (root) => {
            await stackRepo(root, "shop", [PRODUCTION]);
        });
        const pressed = await extension.route("environments/deploy", {
            method: "POST",
            headers: { "content-type": "application/json", origin: "https://me.example.dev" },
            body: JSON.stringify({ repo: "shop", stack: "production" }),
        });
        expect(pressed.status).toBe(200);
        const { record } = EnvironmentAnswerSchema.parse(await pressed.json());
        expect(record).toMatchObject({ repo: "shop", stack: "production", outcome: "queued", trigger: { kind: "manual", by: "person", detail: "from the Deployments board" } });
        await eventually(() => daemon.messages.length > 0);

        expect(daemon.deploys().map((call) => call.body)).toMatchObject([{ repo: "shop", env: { API_TOKEN: "{{secret:API_TOKEN}}" }, reason: "manual: from the Deployments board" }]);
        expect(daemon.messages.map((message) => message.type)).toEqual(["deploy_succeeded"]);
        expect(extension.calls.filter((entry) => !entry.admitted)).toEqual([]);
        expect(extension.calls.map((entry) => entry.line)).toEqual(
            expect.arrayContaining(["POST /system/devices/rog/stacks/production/deploy-managed", "GET /stack-grants", "POST /listeners/deploys/dispatch"]),
        );
    });

    test("the agent's deploy waits for its end, naming the conversation that asked", async () => {
        const daemon = fakeDaemon();
        daemon.grant("shop", "production", "rog", ["API_TOKEN"]);
        const extension = await start(daemon, async (root) => {
            await stackRepo(root, "shop", [PRODUCTION]);
        });
        const result = (await extension.callTool("deploy_environment", { repo: "shop", stack: "production" }, undefined, { conversationId: "c-7" })) as {
            content: { text: string }[];
        };
        expect(result.content[0]?.text).toMatch(/^Deployed shop production at [0-9a-f]{8} on rog \(record dep-/u);
        expect((daemon.deploys()[0]?.body as { reason: string }).reason).toBe("manual: by the agent in conversation c-7");
    });

    test("activity and pipeline reads include all repositories and keep each board or tool caller through settlement", async () => {
        const daemon = fakeDaemon();
        const extension = await start(daemon, async (root) => {
            await stackRepo(root, "shop", [{ name: "test", device: "rog" }, { name: "prod", device: "rog" }]);
            await stackRepo(root, "docs", [{ name: "test", device: "rog" }]);
        });
        const test = { repo: "shop", stack: "test" };
        const promote = { repo: "shop", from: "test", to: "prod" };
        const press = async (action: string, input: unknown) => {
            const before = daemon.messages.length;
            const response = await post(extension, `environments/${action}`, input);
            const { record } = EnvironmentAnswerSchema.parse(await response.json());
            expect(record.trigger.by).toBe("person");
            await eventually(() => daemon.messages.length > before);
            return record;
        };
        const first = await press("deploy", test);
        const rollback = { ...test, to: first.id };
        await press("rollback", rollback);
        await press("promote", promote);
        await extension.callTool("deploy_environment", { repo: "docs", stack: "test" });
        await extension.callTool("rollback_environment", rollback);
        await extension.callTool("promote_environment", promote);

        const read = async (query: string) => EnvironmentRecordsResponseSchema.parse(await (await extension.route(`environments/records?${query}`)).json()).records;
        const records = await read(`since=${Date.parse(first.queuedAt)}`);
        expect(records.map(({ repo, trigger }) => [repo, trigger.kind, trigger.by])).toEqual([
            ["shop", "promote", "agent"], ["shop", "rollback", "agent"], ["docs", "manual", "agent"],
            ["shop", "promote", "person"], ["shop", "rollback", "person"], ["shop", "manual", "person"],
        ]);
        expect(records.every((record) => record.outcome === "succeeded")).toBe(true);
        expect((await read("since=0&limit=1")).map(({ id }) => id)).toEqual([records[0]?.id]);
        expect((await extension.route("environments/records?since=0&limit=2001")).status).toBe(400);
        const { pipelines } = PipelinesResponseSchema.parse(await (await extension.route("environments/pipelines")).json());
        expect(pipelines).toMatchObject([
            { repo: "docs", stages: [{ stack: "test", behind: 0 }] },
            { repo: "shop", head: { commit: first.commit }, stages: [{ stack: "test", behind: 0 }, { stack: "prod", behind: 0 }] },
        ]);
    });

    test("it deactivates, so the host can reload it alone", async () => {
        const extension = await start(fakeDaemon());
        await expect(extension.deactivate()).resolves.toBeUndefined();
        expect(extension.logs.filter((line) => /deactivat/iu.test(line))).toEqual([]);
    });

    test("its stores live in its own state directory, reading the legacy file until the first write there", async () => {
        const extension = await start(fakeDaemon());
        const legacy = join(extension.api.workspaceRoot, ".intentic", "local", "runtime", "extensions", "deployments");
        await mkdir(legacy, { recursive: true });
        await writeFile(join(legacy, "komodo.json"), JSON.stringify({ seenAt: { "device:z440": 5 }, links: { "device:z440": { notes: "notes" } } }));
        const seen = (await (await extension.route("device/z440/seen", { method: "POST" })).json()) as { seenAt: number };
        const written = JSON.parse(await readFile(join(extension.api.stateDir, "komodo.json"), "utf8")) as { seenAt: Record<string, number>; links: Record<string, unknown> };
        // The legacy links came along with the first write, which went to the new place.
        expect(written.seenAt["device:z440"]).toBe(seen.seenAt);
        expect(written.links).toEqual({ "device:z440": { notes: "notes" } });
    });
});
