import { resetSandboxScope } from "@intentic/extension-api";
import { type FakeSession, fakeSessionApi } from "@intentic/extension-api/session-testing";
import { beforeEach, describe, expect, it } from "vitest";
import { bindHost } from "./host";
import { environmentCard, fixCard } from "./launchAgent";
import { isPressing, press, pressFailure, watchPresses } from "./presses";

// A press outlives the view that made it: the reader leaves while Komodo or the engine is still answering. A view mounted
// afterwards reads its row's busy mark and its refusal, and a second press on a row still busy runs nothing (a second
// rollback). A refusal nobody was on the board to read is said as a receipt.
describe(`press`, () => {
    let session: FakeSession;
    beforeEach(() => {
        resetSandboxScope();
        session = fakeSessionApi();
        // SAFETY: presses reach the host's session members alone, which the fake is.
        bindHost(session.api as Parameters<typeof bindHost>[0]);
    });

    const deferred = () => {
        let settle: { resolve: () => void; reject: (cause: Error) => void } = { resolve: () => undefined, reject: () => undefined };
        const promise = new Promise<void>((resolve, reject) => {
            settle = { resolve, reject };
        });
        return { promise, ...settle };
    };
    const rollback = (work: () => Promise<unknown>) => ({ what: `Rolling web back`, failed: `Couldn't roll web back`, work });

    it(`keeps the row busy for any later reader and refuses a second press on it until the first is over`, async () => {
        const watching = watchPresses();
        const first = deferred();
        let ran = 0;
        const asked = rollback(() => {
            ran += 1;
            return first.promise;
        });

        const pressed = press(`production`, `api`, asked);
        expect(isPressing(`production`, `api`)).toBe(true);
        // The same resource id on another connection is another row.
        expect(isPressing(`staging`, `api`)).toBe(false);
        await press(`production`, `api`, asked);
        expect(ran).toBe(1);

        first.resolve();
        await pressed;
        expect(isPressing(`production`, `api`)).toBe(false);
        expect(pressFailure(`production`, `api`)).toBeUndefined();
        expect(session.receipts).toEqual([]);
        watching.dispose();
    });

    it(`keeps a refusal at its row until that row is pressed again`, async () => {
        const watching = watchPresses();
        const answer = deferred();
        const pressed = press(`device:box`, `box/web`, rollback(() => answer.promise));
        answer.reject(new Error(`No deploy before this one to roll back to`));
        await pressed;
        expect(pressFailure(`device:box`, `box/web`)).toContain(`No deploy before this one to roll back to`);
        expect(isPressing(`device:box`, `box/web`)).toBe(false);
        expect(session.receipts).toEqual([]);

        await press(`device:box`, `box/web`, rollback(() => Promise.resolve()));
        expect(pressFailure(`device:box`, `box/web`)).toBeUndefined();
        watching.dispose();
    });

    it(`says a refusal nobody was on the board for, and nothing of one that went well`, async () => {
        await press(`production`, `api`, rollback(() => Promise.resolve()));
        expect(session.receipts).toEqual([]);
        await press(`production`, `api`, rollback(() => Promise.reject(new Error(`Komodo refused`))));
        expect(session.receipts).toMatchObject([{ title: `Couldn't roll web back` }]);
    });
});

// The stand-in card wears the title the backend gives the agent it starts, so the two read as one on the board.
describe(`launch cards`, () => {
    it(`titles a fix as the backend titles it, for a Komodo and for a computer`, () => {
        expect(fixCard(`production`, { name: `api` }).title).toBe(`Fix deployment: api`);
        expect(fixCard(`device:box`, { name: `web` }).title).toBe(`Fix web on box`);
        expect(environmentCard(`device:box`, `web`).title).toBe(`Environment for web on box`);
    });
});
