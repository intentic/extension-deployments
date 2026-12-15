import { describe, expect, test } from "vitest";
import { sandboxNote } from "./sandboxNote";

describe("sandboxNote", () => {
    test("names a computer's sandboxes, running first, and where they are managed", () => {
        const note = sandboxNote("rog", [
            { name: "mig", running: false },
            { name: "intentic", running: true },
            { name: "translations", running: true },
        ]);
        expect(note?.title).toBe("3 sandboxes also on rog");
        expect(note?.description).toBe(
            "Running: intentic, translations. Stopped or asleep: mig. Sandboxes aren't compose stacks, so they're managed on Devices, not here.",
        );
    });

    test("one sandbox is said in the singular, and a side with none running says only what it has", () => {
        expect(sandboxNote("z440", [{ name: "web", running: false }])).toEqual({
            title: "1 sandbox also on z440",
            description: "Stopped or asleep: web. Sandboxes aren't compose stacks, so they're managed on Devices, not here.",
        });
    });

    test("says nothing when the computer runs none, or nobody could look", () => {
        expect(sandboxNote("rog", [])).toBeUndefined();
        expect(sandboxNote("rog", undefined)).toBeUndefined();
    });
});
