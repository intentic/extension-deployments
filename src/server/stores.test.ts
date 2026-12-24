import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type FakeExtension, fakeExtensionApi } from "@intentic/extension-api/testing";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { komodoDoc, komodoStore } from "./komodo-store.js";
import { nativeDoc, nativeStore } from "./native-store.js";

// What the boards keep, on the host's own documents: a link outlives the backend, two changes at once both land, and a
// file this version cannot read is never written over.

let fake: FakeExtension;
beforeEach(async () => {
    fake = await fakeExtensionApi({ manifest: { publisher: "intentic", name: "deployments" } });
    await mkdir(fake.api.stateDir, { recursive: true });
});
afterEach(() => fake.dispose());

const file = (name: string): string => join(fake.api.stateDir, name);

describe("the board's seen marks and links", () => {
    test("changes made together all land, and another start reads them", async () => {
        const store = komodoStore(komodoDoc(fake.api));
        await Promise.all([store.markSeen("prod", 5), store.link("prod", "shop", "shop"), store.link("prod", "web", "site"), store.link("device:rog", "shop", "shop")]);
        await store.link("prod", "web", "");
        const restarted = komodoStore(komodoDoc(fake.api));
        expect(await restarted.overview("prod")).toEqual({ seenAt: 5, links: { shop: "shop" } });
        expect(await restarted.allLinks()).toEqual({ prod: { shop: "shop" }, "device:rog": { shop: "shop" } });
    });

    test("a file from before the agents left it reads as it was", async () => {
        await writeFile(file("komodo.json"), JSON.stringify({ seenAt: { prod: 1 }, links: { prod: { shop: "shop" } }, agents: { prod: [{ stack: "shop" }] } }));
        expect(await komodoStore(komodoDoc(fake.api)).overview("prod")).toEqual({ seenAt: 1, links: { shop: "shop" } });
    });

    test.each([
        ["cut off mid-write", `{"seenAt":{"prod":1},"links":{"prod":{"shop":"sh`],
        ["of a shape this version does not know", JSON.stringify({ seenAt: "yesterday", links: { prod: { shop: "shop" } } })],
    ])("a file %s is left as it is, and a change to it refused", async (_name, text) => {
        await writeFile(file("komodo.json"), text);
        const store = komodoStore(komodoDoc(fake.api));
        expect(await store.links("prod")).toEqual({});
        await expect(store.link("prod", "web", "web")).rejects.toThrow();
        await expect(store.markSeen("prod", 9)).rejects.toThrow();
        expect(await readFile(file("komodo.json"), "utf8")).toBe(text);
    });
});

test("a device board's memory is kept per computer, and an unreadable one is not written over", async () => {
    const store = nativeStore(nativeDoc(fake.api));
    await store.remember("device:rog", { states: { shop: "running" }, alerts: [] });
    expect(await nativeStore(nativeDoc(fake.api)).memory("device:rog")).toEqual({ states: { shop: "running" }, alerts: [] });
    expect((await store.memory("device:z440")).states).toEqual({});

    await writeFile(file("native.json"), "{");
    await expect(nativeStore(nativeDoc(fake.api)).remember("device:rog", { states: {}, alerts: [] })).rejects.toThrow();
    expect(await readFile(file("native.json"), "utf8")).toBe("{");
});
