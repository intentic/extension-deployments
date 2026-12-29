import { describe, expect, test } from "vitest";
import { imageLabel, imageOf, imageWords, kindGlyph } from "./images";

const DIGEST = `sha256:74a779f66fde2edfc94d0a310bf6d5605ebe24e2ef49997a8a78b69494be764d`;

describe(`an image is said as a product and a version, never as a digest`, () => {
    test.each([
        [`cloudflare/cloudflared:2026.9.3@${DIGEST}`, `Cloudflare Tunnel 2026.9.3`],
        [`postgres:18.6-alpine3.24@${DIGEST}`, `PostgreSQL 18.6`],
        [`redis:7-alpine`, `Redis 7`],
        [`grafana/grafana:v11.4`, `Grafana 11.4`],
        [`valkey/valkey:8`, `Valkey 8`],
        [`alpine/socat@${DIGEST}`, `socat`],
        [`ghcr.io/intentic/api:latest`, `api`],
        [`localhost:5000/shop/web:main`, `web`],
        // A commit is no version, however it is tagged.
        [`ghcr.io/acme/shop-web:9e07d31`, `shop-web`],
        [`ghcr.io/acme/shop-web:sha-9e07d31a54c2`, `shop-web`],
        [`ghcr.io/acme/shop-web:7712345`, `shop-web`],
        [`ghcr.io/acme/nightly:20261229`, `nightly 20261229`],
        // Known by its id alone.
        [DIGEST, undefined],
        [`77f585114c32`, undefined],
    ])(`%s`, (image, words) => {
        expect(imageWords(image)).toBe(words);
    });

    test(`the reference beside it keeps its tag and drops what only a machine compares`, () => {
        expect(imageLabel(`ghcr.io/acme/shop-web:9e07d31@${DIGEST}`)).toBe(`shop-web:9e07d31`);
        expect(imageLabel(`alpine/socat@${DIGEST}`)).toBe(`socat`);
        expect(imageLabel(DIGEST)).toBe(`74a779f66fde`);
    });
});

test(`one's own image is no product because it starts with the name of one`, () => {
    expect(imageOf(`ghcr.io/acme/outline-api:2`).product).toBeUndefined();
    expect(imageOf(`ghcr.io/acme/pg-relay:2`).product).toBeUndefined();
    expect(imageOf(`ghcr.io/acme/web`).product).toBeUndefined();
});

test(`a service is drawn by what its name says it does`, () => {
    expect([`web`, `api`, `worker`, `ingress`, `pg-relay`, `migrate`, `db-migrate`, `app_db`, `redis-1`, `thing`].map(kindGlyph)).toEqual([
        `globe`,
        `code`,
        `cog`,
        `arrows-h`,
        `database`,
        `list-check`,
        `list-check`,
        `database`,
        `memory`,
        `box`,
    ]);
});
