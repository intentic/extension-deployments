import { expect, test } from "vitest";
import type { DeployService, DeployServiceState } from "./contract";
import type { StackPart } from "./estate";
import { ageOf, purposeOf, servicesInOrder, serviceWords, sinceOf, stackFace } from "./stackWords";

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 29, 12);

const service = (name: string, image: string, over: Partial<DeployService> = {}): DeployService => ({ name, image, updateAvailable: false, state: `up`, ...over });
// SAFETY: each function under test reads only the fields it names in its Pick, which every case here gives.
const part = (over: Record<string, unknown>): StackPart =>
    ({ name: `shop`, services: [], environment: undefined, resource: undefined, state: `running`, deploying: false, commit: undefined, since: undefined, ...over }) as unknown as StackPart;

test("a stack wears what it is for, not the database under it", () => {
    const wordpress = [service(`db`, `mariadb:11`), service(`wp`, `wordpress:6`)];
    expect(stackFace(wordpress).logo).toBe(`wordpress`);
    expect(stackFace([service(`api`, `acme/api`), service(`postgres`, `postgres:17`)])).toEqual({ logo: undefined, icon: `boxes` });
    // On its own, the database is the stack.
    expect(stackFace([service(`postgres`, `postgres:17`)]).logo).toBe(`postgresql`);
});

test("the services in trouble are drawn first and the finished ones last, since a long line is cut short", () => {
    const services = [
        service(`migrate`, `acme/api`, { state: `done` }),
        service(`postgres`, `postgres:17`),
        service(`api`, `acme/api`),
        service(`worker`, `acme/worker`, { state: `down` }),
    ];
    expect(servicesInOrder(part({ services })).map((each) => each.name)).toEqual([`worker`, `api`, `postgres`, `migrate`]);
});

test("a service on the hover card says how it stands, in the words the open stack uses", () => {
    const words = (state: DeployServiceState, image: string, status?: string) => serviceWords(service(`x`, image, { state, status }), `running`);
    expect(words(`down`, `postgres:17`, `Exited (1) 2 hours ago`)).toBe(`crashed (exit 1) 2 hours ago`);
    expect(words(`up`, `postgres:17-alpine`, `Up 3 days`)).toBe(`up 3 days`);
    expect(words(`up`, `acme/api:latest`)).toBe(`running`);
    expect(words(`done`, `postgres:17`)).toBe(`finished`);
});

test("what a stack is: how its manifest opens, else its product, else how many it runs", () => {
    const described = (description: string) => purposeOf(part({ environment: { description } }));
    expect(described(`app.acme.dev and api.acme.dev: web, api and Postgres behind a tunnel.`)).toBe(`app.acme.dev and api.acme.dev`);
    expect(described(`The hot standby (ha/README.md). It waits.`)).toBe(`The hot standby`);
    expect(described(`Production`)).toBe(`Production`);
    expect(purposeOf(part({ services: [service(`postgres`, `postgres:17`)] }))).toBe(`PostgreSQL 17`);
    // An image known by its id is said by the service, and nothing says the stack's own name twice.
    expect(purposeOf(part({ services: [service(`valkey`, `sha256:77f585114c32fbca`)] }))).toBe(`valkey`);
    expect(purposeOf(part({ name: `docs`, services: [service(`web`, `acme/docs:2f61c0e`)] }))).toBe(`web`);
    expect(purposeOf(part({ name: `docs`, services: [service(`docs`, `acme/docs:2f61c0e`)] }))).toBeUndefined();
    expect(purposeOf(part({ services: [service(`a`, `x`), service(`b`, `y`)] }))).toBe(`2 services`);
});

test("the moment at a row's end is one time and the verb its glyph stands for", () => {
    const said = (over: Record<string, unknown>) => {
        const since = sinceOf(part(over), NOW);
        return since === undefined ? undefined : [since.kind, since.words, since.said];
    };
    expect(said({ since: NOW - 75 * HOUR })).toEqual([`up`, `up 3d`, `up 3d`]);
    expect(said({ since: NOW - 3 * HOUR, commit: `9e07d31a54c2` })).toEqual([`deployed`, `3h ago`, `deployed 3h ago`]);
    // A managed stack that broke was still deployed when it was; any other has no moment but the one its problem says.
    expect(said({ since: NOW - 3 * HOUR, commit: `9e07d31a54c2`, state: `unhealthy` })).toEqual([`deployed`, `3h ago`, `deployed 3h ago`]);
    expect(said({ since: NOW - 3 * HOUR, state: `unhealthy` })).toBeUndefined();
    expect(said({ deploying: true })).toEqual([`deploying`, `now`, `deploying now`]);
    const down = [service(`a`, `x`, { state: `stopped`, since: NOW - 50 * HOUR }), service(`b`, `y`, { state: `stopped`, since: NOW - 49 * HOUR })];
    expect(said({ state: `stopped`, services: down })).toEqual([`stopped`, `2d ago`, `stopped 2d ago`]);
    expect(said({ state: `stopped` })).toEqual([`stopped`, `stopped`, `stopped`]);
    expect([ageOf(NOW, NOW), ageOf(NOW - 59 * 60_000, NOW)]).toEqual([`1m`, `59m`]);
});
