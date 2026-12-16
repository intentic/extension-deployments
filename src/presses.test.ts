import { resetSandboxScope } from "@intentic/extension-api";
import { beforeEach, describe, expect, it } from "vitest";
import { environmentCard, fixCard } from "./launchAgent";
import { isPressing, press, pressFailure } from "./presses";

// A press outlives the view that made it: the reader leaves while Komodo or the engine is still answering. Its row's
// busy mark and its refusal are module state, so a view mounted afterwards reads them, and a second press on a row
// still busy runs nothing (a second rollback, a second agent).
describe(`press`, () => {
    beforeEach(resetSandboxScope);

    const deferred = () => {
        let settle: { resolve: () => void; reject: (cause: Error) => void } = { resolve: () => undefined, reject: () => undefined };
        const promise = new Promise<void>((resolve, reject) => {
            settle = { resolve, reject };
        });
        return { promise, ...settle };
    };

    it(`keeps the row busy for any later reader and refuses a second press on it until the first is over`, async () => {
        const first = deferred();
        let ran = 0;
        const work = (): Promise<void> => {
            ran += 1;
            return first.promise;
        };

        const pressed = press(`production`, { busy: `api`, failure: `api` }, work);
        expect(isPressing(`production`, `api`)).toBe(true);
        expect(await press(`production`, { busy: `api`, failure: `alert-1` }, work)).toBe(false);
        expect(ran).toBe(1);

        first.resolve();
        expect(await pressed).toBe(true);
        expect(isPressing(`production`, `api`)).toBe(false);
        expect(pressFailure(`production`, `api`)).toBeUndefined();
    });

    it(`keeps a refusal at its target until that target is pressed again`, async () => {
        const rollback = deferred();
        const pressed = press(`device:box`, { busy: `environment:web:prod`, failure: `environment:web:prod` }, () => rollback.promise);
        rollback.reject(new Error(`No deploy before this one to roll back to`));
        await pressed;

        // What a view mounted after the refusal reads.
        expect(pressFailure(`device:box`, `environment:web:prod`)).toBe(`No deploy before this one to roll back to`);
        expect(isPressing(`device:box`, `environment:web:prod`)).toBe(false);

        await press(`device:box`, { busy: `environment:web:prod`, failure: `environment:web:prod` }, () => Promise.resolve());
        expect(pressFailure(`device:box`, `environment:web:prod`)).toBeUndefined();
    });

    it(`keeps an agent's refusal at the incident that asked, its row busy meanwhile`, async () => {
        const start = deferred();
        const pressed = press(`production`, { busy: `api`, failure: `alert-1` }, () => start.promise);
        expect(isPressing(`production`, `api`)).toBe(true);
        start.reject(new Error(`No model with allowance left`));
        await pressed;

        expect(pressFailure(`production`, `alert-1`)).toBe(`No model with allowance left`);
        expect(pressFailure(`production`, `api`)).toBeUndefined();
    });

    it(`keys by connection, and a sandbox switch takes everything off the next one's board`, async () => {
        const pending = deferred();
        const pressed = press(`production`, { busy: `api`, failure: `api` }, () => pending.promise);
        expect(isPressing(`staging`, `api`)).toBe(false);

        resetSandboxScope();
        expect(isPressing(`production`, `api`)).toBe(false);
        pending.reject(new Error(`Komodo refused`));
        await pressed;
        expect(pressFailure(`production`, `api`)).toBeUndefined();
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
