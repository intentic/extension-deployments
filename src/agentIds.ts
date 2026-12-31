import { fnvDigest } from "@intentic/sandbox-contract/ids/conversation-ids";
import type { DeployAgent } from "./contract";

/** The conversation an agent on a stack runs in, readable on the board, and one per stack of one connection: two computers
 *  may run a stack of the same name. The backend starts it by this, and the Inbox's row names it before there is one. */
export const agentIdOf = (connection: string, stack: string, kind: DeployAgent["kind"]): string =>
    `deploy-${kind === `fix` ? `fix` : `env`}-${stack.replaceAll(/[^a-zA-Z0-9-]/gu, `-`).slice(0, 32)}-${fnvDigest(`${connection}\n${stack}`)}`;
