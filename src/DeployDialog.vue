<!-- Deploy a workspace repository to one of the owner's computers as a compose stack: which computer, which repository,
     the name it runs under there (said with where it lands), and what is and isn't sent. Opened from a stack it already
     is (the computer and repository are known) or from the estate's Deploy (both are picked here). -->
<script setup lang="ts">
import { errorMessage } from "@intentic/base/errors";
import { AgentRunButton, Button, Modal, Notice, noticeOf, Picker, type PickerOption, toneInk, ui, useAgentRunPick } from "@intentic/extension-ui";
import { computed, ref, watch } from "vue";
import { type AgentPress, type DeployRepoLink, FIX_JOB, stackNameFor, StackNameSchema } from "./contract";
import { host } from "./host";
import { pressOf } from "./launchAgent";

/** A computer a repository can be deployed to, with where its stacks land and the repositories it can take. */
export interface DeployTarget {
    readonly device: string;
    readonly root: string | undefined;
    readonly repos: readonly DeployRepoLink[];
}

const { targets, device, repo, run, environment } = defineProps<{
    targets: readonly DeployTarget[];
    /** Preselected, when opened from a stack or a computer. */
    device?: string | undefined;
    repo?: string | undefined;
    // Resolves once the deploy has started; throws with the refusal otherwise.
    run: (input: { device: string; repo: string; stack: string }) => Promise<unknown>;
    // Starts the agent turn that fills the stack's .env from stored secrets.
    environment: (input: { device: string; repo: string; stack: string; press: AgentPress }) => Promise<unknown>;
}>();
const open = defineModel<boolean>({ required: true });
const picker = useAgentRunPick(() => host().models, FIX_JOB);

const pickedDevice = ref<string | undefined>(undefined);
const pickedRepo = ref<string | undefined>(undefined);
const stack = ref(``);
const failure = ref<string | undefined>(undefined);

const target = computed(() => targets.find((each) => each.device === pickedDevice.value));
const link = computed(() => target.value?.repos.find((each) => each.repo === pickedRepo.value));
const deviceOptions = computed<PickerOption[]>(() => targets.map((each) => ({ value: each.device, label: each.device, icon: `server`, mono: true })));
const repoOptions = computed<PickerOption[]>(() => (target.value?.repos ?? []).map((each) => ({ value: each.repo, label: each.repo, mono: true })));

watch(
    open,
    (isOpen) => {
        if (isOpen) {
            pickedDevice.value = device ?? (targets.length === 1 ? targets[0]?.device : undefined);
            pickedRepo.value = repo;
            failure.value = undefined;
        }
    },
    { immediate: true },
);
// The linked stack when there is one (a redeploy goes where the last one went), else one named after the project.
watch(
    link,
    (chosen) => {
        if (chosen !== undefined) {
            stack.value = chosen.linkedStack ?? stackNameFor(chosen.projectName);
        }
    },
    { immediate: true },
);

const valid = computed(() => link.value !== undefined && pickedDevice.value !== undefined && StackNameSchema.safeParse(stack.value.trim()).success);
const where = computed(() => (target.value?.root === undefined ? undefined : `${target.value.root}/${stack.value.trim() || `<name>`}`));
const named = computed(() => pickedDevice.value ?? `the computer`);

const input = (): { device: string; repo: string; stack: string } | undefined =>
    link.value === undefined || pickedDevice.value === undefined ? undefined : { device: pickedDevice.value, repo: link.value.repo, stack: stack.value.trim() };
const start = async (): Promise<void> => {
    const chosen = input();
    if (chosen === undefined) {
        return;
    }
    failure.value = undefined;
    try {
        await run(chosen);
        open.value = false;
    } catch (cause) {
        failure.value = errorMessage(cause);
    }
};
const setUpEnvironment = async (): Promise<void> => {
    const chosen = input();
    if (chosen === undefined) {
        return;
    }
    failure.value = undefined;
    try {
        await environment({ ...chosen, press: pressOf(picker) });
        open.value = false;
    } catch (cause) {
        failure.value = errorMessage(cause);
    }
};
</script>

<template>
    <Modal v-model:open="open" size="md" header="Deploy a repository">
        <div class="@container flex flex-col gap-4">
            <div class="grid gap-3 @sm:grid-cols-2">
                <label class="flex min-w-0 flex-col gap-1.5 text-sm">
                    Computer
                    <Picker v-model="pickedDevice" :options="deviceOptions" placeholder="Pick a computer" aria-label="Computer" />
                </label>
                <label class="flex min-w-0 flex-col gap-1.5 text-sm">
                    Repository
                    <Picker v-model="pickedRepo" :options="repoOptions" :disabled="target === undefined" placeholder="Pick a repository" aria-label="Repository" />
                </label>
            </div>
            <p v-if="target !== undefined && target.repos.length === 0" class="text-xs text-muted">
                No repository in this workspace has a compose file at its root to deploy to {{ named }}.
            </p>

            <label class="flex flex-col gap-1.5 text-sm">
                Stack name on {{ named }}
                <input v-model="stack" type="text" autocomplete="off" spellcheck="false" :class="ui.input(`w-full font-mono`)" :disabled="link === undefined" />
                <span v-if="link !== undefined && !valid && stack.trim() !== ``" class="text-2xs" :class="toneInk(`danger`)">Lowercase letters, digits, dash and underscore, starting with a letter or digit.</span>
                <span v-else-if="where && link !== undefined" class="text-2xs text-muted">Runs from <code>{{ where }}</code>; deploying again replaces its files, never its data.</span>
            </label>

            <p class="text-2xs text-muted">
                Its last commit is packed here and started there with <code>docker compose up -d --build</code>; uncommitted changes stay here. Secrets are
                never sent: a <code>.env</code> beside the stack is kept, and the agent can fill it from your stored secrets.
            </p>

            <Notice v-if="failure" :of="noticeOf(failure)" />
        </div>

        <template #footer>
            <Button tier="quiet" label="Cancel" @click="open = false" />
            <AgentRunButton tier="boring" label="Set up its .env with the agent" :picker="picker" :disabled="!valid" @run="setUpEnvironment" />
            <!-- A promise-returning handler locks the button and shows its wait. -->
            <Button tier="accent" label="Deploy" :disabled="!valid" @click="start" />
        </template>
    </Modal>
</template>
