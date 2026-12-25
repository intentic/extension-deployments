import { describe, expect, test } from "vitest";
import { sandboxNote } from "./sandboxNote";

describe("sandboxNote", () => {
    test("names a computer's sandboxes, running first, and where they are managed", () => {
        expect(
            sandboxNote("rog", [
                { name: "mig", running: false },
                { name: "intentic", running: true },
                { name: "translations", running: true },
            ]),
        ).toEqual({
            title: "Sandboxes on rog",
            rows: [
                { label: "Running", value: "intentic, translations" },
                { label: "Stopped", value: "mig" },
            ],
            note: "Managed on Devices",
        });
    });

    test("a side with none says nothing", () => {
        expect(sandboxNote("z440", [{ name: "web", running: false }])?.rows).toEqual([{ label: "Stopped", value: "web" }]);
    });

    test("says nothing when the computer runs none, or nobody could look", () => {
        expect(sandboxNote("rog", [])).toBeUndefined();
        expect(sandboxNote("rog", undefined)).toBeUndefined();
    });
});
