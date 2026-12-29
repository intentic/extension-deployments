import type { IconName } from "@intentic/extension-ui";
import type { DeployService, DeployState } from "./contract";
import { recordTime, shortCommit } from "./environments";
import { inTrouble, serviceState, type StackPart, statusWords } from "./estate";
import { imageOf, imageWords, kindGlyph } from "./images";
import { type ChangeBy, recordBy } from "./changes";

// WHAT A STACK'S ROW SAYS, AND WHAT IT IS DRAWN WITH (2026-12-29, the owner: "various deployed app names are not too
// readable, often contain long sha hashes and generally are not scannable", "some non-understandable hashes", "time doesn't
// even use some icon"). A row is a mark, a name, one line under it and a moment, each chosen here. Pure.

/** What draws a service or a stack: a brand's logo over the glyph that stands in for it. */
export interface Face {
    readonly logo: string | undefined;
    readonly icon: IconName;
}

export const serviceFace = (service: Pick<DeployService, `name` | `image`>): Face => ({
    logo: imageOf(service.image).product?.logo,
    icon: kindGlyph(service.name),
});

/**
 * A stack's own mark. One service is what the stack is, whatever it is; of several, the product they stand up (WordPress
 * over its MariaDB), and never the database or the tunnel under them, which every other stack has as well.
 */
export const stackFace = (services: readonly DeployService[]): Face => {
    const [only] = services;
    if (services.length === 1 && only !== undefined) {
        return serviceFace(only);
    }
    const product = services.map((service) => imageOf(service.image).product).find((each) => each?.role === `app` && each.logo !== undefined);
    return { logo: product?.logo, icon: `boxes` };
};

// Broken first, then the stack's own services, then what they stand on, and last what has finished or was stopped.
const standing = (service: DeployService, stack: DeployState): number => {
    const state = serviceState(service, stack);
    return inTrouble(service, stack) ? 0 : state === `done` || state === `stopped` ? 3 : imageOf(service.image).product?.role === `base` ? 2 : 1;
};

/** A stack's services in the order a row draws them, which cuts a long list short. */
export const servicesInOrder = (part: Pick<StackPart, `services` | `state`>): readonly DeployService[] =>
    part.services.toSorted((a, b) => standing(a, part.state) - standing(b, part.state));

const SERVICE_WORDS: Readonly<Record<string, string>> = { up: `running`, starting: `starting`, stopped: `stopped`, done: `finished`, unknown: `unknown` };

/** How one service stands, as the open stack's own table says it. */
export const serviceWords = (service: DeployService, stack: DeployState): string => {
    const state = serviceState(service, stack);
    return statusWords(service.status) ?? SERVICE_WORDS[state] ?? state;
};

// A manifest's description opens with what the stack is and goes on to explain it ("The platform's hot standby on another
// ISP: Postgres streaming from z440, and a controller that…"): the opening is the name a person would give it.
const opening = (description: string): string => {
    const [first = ``] = description.trim().split(/[:.;](?=\s|$)|\s\(/u);
    return first.trim();
};

/** What a stack is, in one short line, for one with nothing wrong to say instead. */
export const purposeOf = (part: Pick<StackPart, `name` | `services` | `environment` | `resource`>): string | undefined => {
    const said = opening(part.environment?.description ?? ``);
    if (said !== ``) {
        return said;
    }
    if (part.services.length > 1) {
        return `${part.services.length} services`;
    }
    const [only] = part.services;
    const image = only?.image ?? part.resource?.image;
    const words = image === undefined ? undefined : imageWords(image);
    return [words, only?.name].find((each) => each !== undefined && each.toLowerCase() !== part.name.toLowerCase());
};

// ---- since when -----------------------------------------------------------------------------------------------------

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** An age in its largest unit ("8h", "19d"): rows are compared, and "1d 21h" beside "8h 34m" has to be worked out. */
export const ageOf = (at: number, now: number): string => {
    const ms = Math.max(0, now - at);
    return ms >= DAY ? `${Math.floor(ms / DAY)}d` : ms >= HOUR ? `${Math.floor(ms / HOUR)}h` : `${Math.max(1, Math.floor(ms / MINUTE))}m`;
};

/** The moment at a row's end. The glyph says which one it is, so the words are the time alone and a column of them compares. */
export interface Since {
    readonly kind: `deploying` | `deployed` | `up` | `stopped`;
    readonly words: string;
    /** The whole of it, for a screen reader and the hover card. */
    readonly said: string;
    readonly at: number | undefined;
    /** The commit it runs and what put it there, for the hover card: nothing a list is read by. */
    readonly commit: string | undefined;
    readonly by: string | undefined;
}

const BY: Record<ChangeBy, string> = {
    agent: `an agent`,
    person: `by hand`,
    ci: `CI`,
    images: `newer images`,
    after: `another stack`,
    secret: `a changed secret`,
    engine: `a rollback`,
};

/** When a stack went down: its last service to stop. */
const stoppedAt = (part: Pick<StackPart, `services` | `state`>): number | undefined => {
    const ends = part.services.flatMap((service) => (service.since !== undefined && serviceState(service, part.state) !== `up` ? [service.since] : []));
    return ends.length === 0 ? undefined : Math.max(...ends);
};

export const sinceOf = (part: Pick<StackPart, `services` | `state` | `deploying` | `commit` | `since` | `environment`>, now: number): Since | undefined => {
    const bare = { at: undefined, commit: undefined, by: undefined };
    if (part.deploying) {
        const active = part.environment?.active;
        return {
            ...bare,
            kind: `deploying`,
            words: `now`,
            said: `deploying now`,
            ...(active === undefined ? {} : { at: recordTime(active), commit: shortCommit(active.commit), by: BY[recordBy(active)] }),
        };
    }
    if (part.state === `stopped`) {
        const at = stoppedAt(part);
        const words = at === undefined ? `stopped` : `${ageOf(at, now)} ago`;
        return { ...bare, kind: `stopped`, words, said: at === undefined ? words : `stopped ${words}`, at };
    }
    if (part.commit !== undefined && part.since !== undefined) {
        const current = part.environment?.current;
        const words = `${ageOf(part.since, now)} ago`;
        return { kind: `deployed`, words, said: `deployed ${words}`, at: part.since, commit: shortCommit(part.commit), by: current === undefined ? undefined : BY[recordBy(current)] };
    }
    // How long a broken stack's other services have been up is no answer to anything: what broke says its own time.
    if (part.state !== `running` || part.since === undefined) {
        return undefined;
    }
    const words = `up ${ageOf(part.since, now)}`;
    return { ...bare, kind: `up`, words, said: words, at: part.since };
};
