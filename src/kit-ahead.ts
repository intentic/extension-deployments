import type { DefineComponent } from "vue";

// What the running editor's kit has (extension API 2.101, the floor in intentic-extension.json) and the published
// `@intentic/extension-ui` this repository builds against does not yet: types alone, since the host supplies the kit. A
// kit release that has them makes this file fail the typecheck as a duplicate, which is when it goes.
declare module "@intentic/extension-ui" {
    export interface SandboxFace {
        readonly name: string;
        readonly image: string | null;
    }
    export const sandboxFaceOf: (url: string | undefined) => SandboxFace | undefined;
    export const SandboxMark: DefineComponent<{ url?: string | undefined; size: number }>;
}
