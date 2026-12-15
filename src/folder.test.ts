import { describe, expect, test } from "vitest";
import { folderLabel } from "./folder";

describe("folderLabel", () => {
    test("says a home directory as ~, on every system a stack runs on", () => {
        expect(folderLabel("/home/radarsu/repositories/mig")).toBe("~/repositories/mig");
        expect(folderLabel("/root/.intentic/machine/stacks/web")).toBe("~/.intentic/machine/stacks/web");
        expect(folderLabel("/Users/ann/code/app")).toBe("~/code/app");
        expect(folderLabel("C:\\Users\\radar\\code\\app")).toBe("~\\code\\app");
    });

    test("leaves any other folder whole, and a name that only starts like a home alone", () => {
        expect(folderLabel("/etc/komodo/stacks/atlas")).toBe("/etc/komodo/stacks/atlas");
        expect(folderLabel("/rootfs/app")).toBe("/rootfs/app");
    });
});
