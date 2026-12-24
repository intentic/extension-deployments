import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ORPCError } from "@orpc/server";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { AgentAsk } from "./board-agents.js";
import { deviceBoard } from "./device-board.js";
import type { DeviceDaemon, DeviceDeployed, StackOp } from "./device-daemon.js";
import { deviceOperations } from "./device-operations.js";
import { readFileOrUndefined } from "./discover.js";
import { memoryDoc } from "./engine/doc.js";
import { emptyKomodoState, type KomodoState, komodoStore } from "./komodo-store.js";
import type { DeviceStacks } from "./native-overview.js";
import { type NativeState, nativeStore } from "./native-store.js";

// A daemon whose answers the test sets, and which records what it was asked; `gate` holds a deploy until released, so
// a test can look at the board while it runs.
const fakeDaemon = () => {
    let stacks: DeviceStacks | Error = { root: "/home/me/.intentic-machine/stacks", stacks: [] };
    const ops: [string, string, StackOp][] = [];
    const deploys: [string, string, string][] = [];
    let release: (answer: DeviceDeployed | Error) => void = () => {};
    const unsupported = async (): Promise<never> => {
        throw new Error("this agent predates inspection");
    };
    const daemon: DeviceDaemon = {
        hostStats: unsupported,
        stats: unsupported,
        config: unsupported,
        files: unsupported,
        file: unsupported,
        diff: unsupported,
        stacks: async () => {
            if (stacks instanceof Error) {
                throw stacks;
            }
            return stacks;
        },
        op: async (device, stack, op) => {
            ops.push([device, stack, op]);
            return "done";
        },
        logs: async () => "api  | listening on :3000",
        deploy: (device, stack, repo) => {
            deploys.push([device, stack, repo]);
            return new Promise((resolve, reject) => {
                release = (answer) => (answer instanceof Error ? reject(answer) : resolve(answer));
            });
        },
    };
    return {
        daemon,
        ops,
        deploys,
        setStacks: (next: DeviceStacks | Error) => {
            stacks = next;
        },
        finishDeploy: (answer: DeviceDeployed | Error) => release(answer),
    };
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

// The board once nothing it was asked to do still runs: a deploy's end is recorded after its link is written to disk.
const finished = (board: ReturnType<typeof deviceBoard>, device: string) =>
    vi.waitFor(async () => expect((await board.overview(device)).operations.every((operation) => operation.finishedAt !== undefined)).toBe(true), { timeout: 5_000, interval: 5 });

describe("deviceBoard", () => {
    let root: string;
    let fake: ReturnType<typeof fakeDaemon>;
    let agents: AgentAsk[];
    let kept: { komodo: ReturnType<typeof memoryDoc<KomodoState>>; native: ReturnType<typeof memoryDoc<NativeState>> };
    let holds: string[];
    let board: ReturnType<typeof deviceBoard>;

    beforeEach(async () => {
        root = await mkdtemp(join(tmpdir(), "deploy-board-"));
        await mkdir(join(root, "shop", ".git"), { recursive: true });
        await writeFile(join(root, "shop", "compose.yaml"), "name: shop\nservices:\n  web:\n    build: .\n");
        await mkdir(join(root, "notes", ".git"), { recursive: true });
        fake = fakeDaemon();
        agents = [];
        holds = [];
        kept = { komodo: memoryDoc(emptyKomodoState()), native: memoryDoc<NativeState>({ memory: {} }) };
        board = deviceBoard(deps());
    });

    const deps = () => ({
        daemon: fake.daemon,
        store: komodoStore(kept.komodo),
        memory: nativeStore(kept.native),
        operations: deviceOperations({
            hold: (label) => {
                holds.push(label);
                return { dispose: () => void holds.splice(holds.indexOf(label), 1) };
            },
        }),
        scan: { root, read: readFileOrUndefined },
        repoDirs: async () => [join(root, "notes"), join(root, "shop")],
        agents: {
            start: async (ask: AgentAsk) => {
                agents.push(ask);
                return { conversationId: "c1" };
            },
            on: async (connection: string, stacks: Iterable<string>) =>
                [...new Set(stacks)].map((stack) => ({
                    stack,
                    kind: "fix" as const,
                    conversationId: `${connection}/${stack}`,
                    startedAt: 1,
                    stance: "working" as const,
                    ongoing: true,
                    label: "Agent working",
                    hint: "",
                })),
        },
        log: () => {},
    });

    test("an unreachable computer degrades to a board that says why", async () => {
        fake.setStacks(new Error(`the "Run commands" switch is off on z440`));
        const overview = await board.overview("z440");
        expect(overview).toMatchObject({ source: "device", reachable: false, unreachableReason: `the "Run commands" switch is off on z440` });
        expect(overview.servers).toEqual([{ id: "z440", name: "z440", state: "unreachable", url: "" }]);
        // The repos are still there to deploy once it answers.
        expect(overview.repos.map((repo) => repo.repo)).toEqual(["shop"]);
    });

    test("names the computer's sandboxes beside its stacks, and a listing that fails leaves the board whole", async () => {
        fake.daemon = { ...fake.daemon, sandboxes: async () => [{ name: "mig", running: true }] };
        const named = deviceBoard({ ...deps(), daemon: fake.daemon });
        expect((await named.overview("rog")).sandboxes).toEqual([{ name: "mig", running: true }]);

        const failing = deviceBoard({ ...deps(), daemon: { ...fake.daemon, sandboxes: async () => Promise.reject(new Error("switch off")) } });
        const overview = await failing.overview("rog");
        expect(overview.reachable).toBe(true);
        expect(overview).not.toHaveProperty("sandboxes");
        // A daemon fake (or an older client) with no sandbox reader says nothing of them.
        expect(await board.overview("rog")).not.toHaveProperty("sandboxes");
    });

    test("a deploy answers at once, shows while it runs, links the repo and records the commit", async () => {
        await board.deploy("z440", "shop", "shop");
        expect(fake.deploys).toEqual([["z440", "shop", "shop"]]);
        const running = await board.overview("z440");
        expect(running.operations).toMatchObject([{ stack: "shop", action: "deploy", repo: "shop", by: "person" }]);
        expect(running.operations[0]?.finishedAt).toBeUndefined();
        // A restart of the sandbox that can wait waits for it.
        expect(holds).toEqual(["Deploying shop"]);

        fake.finishDeploy({ stack: "shop", path: "/srv/shop", commit: "a".repeat(40), output: "Started" });
        await finished(board, "z440");
        expect(holds).toEqual([]);
        fake.setStacks({
            root: "/srv",
            stacks: [
                {
                    name: "shop",
                    status: "running(1)",
                    configFiles: [],
                    managed: true,
                    sandbox: false,
                    services: [{ service: "web", container: "shop-web-1", image: "shop-web", state: "running", status: "Up 1 second" }],
                },
            ],
        });
        const after = await board.overview("z440");
        expect(after.operations[0]).toMatchObject({ commit: "a".repeat(40) });
        expect(after.operations[0]?.error).toBeUndefined();
        expect(after.repos.find((repo) => repo.repo === "shop")?.linkedStack).toBe("shop");
    });

    test("a second press on a busy stack is refused rather than racing it", async () => {
        await board.deploy("z440", "shop", "shop");
        await expect(board.deploy("z440", "shop", "shop")).rejects.toBeInstanceOf(ORPCError);
        fake.finishDeploy(new Error("compose: build failed"));
        await finished(board, "z440");
        const overview = await board.overview("z440");
        expect(overview.operations[0]?.error).toBe("compose: build failed");
    });

    test("only a workspace repo with a compose file can be deployed", async () => {
        await expect(board.deploy("z440", "notes", "notes")).rejects.toThrow(/compose file/);
        await expect(board.deploy("z440", "../etc", "etc")).rejects.toThrow(/compose file/);
        expect(fake.deploys).toEqual([]);
    });

    test("the board's verbs become compose's", async () => {
        board.action("z440", "shop", "deploy");
        await settle();
        board.action("z440", "web", "pull");
        await settle();
        expect(fake.ops).toEqual([
            ["z440", "shop", "up"],
            ["z440", "web", "pull"],
        ]);
    });

    test("an environment turn names the folder and keeps secret values out of the conversation", async () => {
        fake.setStacks({ root: "/srv", stacks: [] });
        // SAFETY: a caller is passed on as it came; nothing here reads it.
        const by = { kind: "person", assertion: "owner-pressed" } as unknown as AgentAsk["pressedBy"];
        const press = { pick: { agent: "claude", model: "claude-opus-4-8" } };
        await board.environment("z440", "shop", { repo: "shop", by, press });
        expect(agents).toHaveLength(1);
        // The pick rides with whoever made it, or the sandbox runs the turn on the job's setup.
        expect(agents[0]).toMatchObject({ connection: "device:z440", stack: "shop", kind: "environment", press, pressedBy: by });
        expect(agents[0]?.prompt).toContain("/srv/shop");
        expect(agents[0]?.prompt).toContain("{{secret:NAME}}");
    });

    test("the board names who is on its stacks, a computer that does not answer by the ones it knew", async () => {
        const service = { service: "web", container: "web-1", image: "web", state: "running", status: "Up 1 second" };
        fake.setStacks({ root: "/srv", stacks: [{ name: "web", status: "running(1)", configFiles: [], managed: false, sandbox: false, services: [service] }] });
        await deps().store.link("device:rog", "shop", "shop");
        expect((await board.overview("rog")).agents.map((agent) => agent.conversationId)).toEqual(["device:rog/web", "device:rog/shop"]);
        fake.setStacks(new Error("offline"));
        expect((await board.overview("rog")).agents.map((agent) => agent.conversationId)).toEqual(["device:rog/web", "device:rog/shop"]);
    });

    test("a managed environment's fix ships through its manifest, never a hand-written .env", async () => {
        fake.setStacks({
            root: "/srv",
            stacks: [
                {
                    name: "production",
                    status: "running(1)",
                    configFiles: ["/srv/production/compose.yaml"],
                    workingDir: "/srv/production",
                    managed: true,
                    sandbox: false,
                    services: [{ service: "web", container: "production-web-1", image: "web", state: "restarting", status: "Restarting (1)" }],
                },
            ],
        });
        await board.fix("z440", "production", { managed: "shop" });
        expect(agents[0]?.prompt).toContain(`deploy_environment (repo "shop", stack "production")`);
        expect(agents[0]?.prompt).toContain("Never edit its .env");
        expect(agents[0]?.prompt).not.toContain("deploy_to_device");
    });
});
