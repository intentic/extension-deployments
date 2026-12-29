import type { IconName } from "@intentic/extension-ui";

// WHAT A CONTAINER'S IMAGE IS CALLED (2026-12-29). A compose file pins an image so a machine can find it again:
// `cloudflare/cloudflared:2026.9.3@sha256:072c…`, `ghcr.io/acme/api:9e07d31`, or a bare image id. None of that is a name,
// and the list printed it as one, 64 letters of digest under "wp-valkey". A reader knows it as a product and a version
// ("Cloudflare Tunnel 2026.9.3", "PostgreSQL 18.6"), so that is what is said; the exact reference is a hover away in the
// inspector. Pure.

/** A product people know by its mark. */
export interface Product {
    readonly name: string;
    /** Its simple-icons slug, checked against the CDN the kit draws from; absent where it has no mark there. */
    readonly logo?: string;
    /**
     * What a stack is FOR (`app`: Grafana, WordPress), or what one stands on (`base`: its database, its cache, its tunnel).
     * A stack wears an app's mark as its own; every second stack has a Postgres in it, so that one names nothing.
     */
    readonly role: `app` | `base`;
}

const app = (name: string, logo?: string): Product => ({ name, role: `app`, ...(logo === undefined ? {} : { logo }) });
const base = (name: string, logo?: string): Product => ({ name, role: `base`, ...(logo === undefined ? {} : { logo }) });

// By the image's own name, the last part of its path; the first that matches wins, so the narrower ones stand first.
const PRODUCTS: readonly (readonly [RegExp, Product])[] = [
    [/^(?:postgres|postgresql|postgis|pgvector|pgbouncer|pgadmin4?)$/u, base(`PostgreSQL`, `postgresql`)],
    [/^timescale/u, base(`Timescale`, `timescale`)],
    [/^valkey/u, base(`Valkey`)],
    [/^(?:redis|redis-stack|redis-commander)/u, base(`Redis`, `redis`)],
    [/^memcached/u, base(`Memcached`)],
    [/^mariadb/u, base(`MariaDB`, `mariadb`)],
    [/^mysql/u, base(`MySQL`, `mysql`)],
    [/^mongo/u, base(`MongoDB`, `mongodb`)],
    [/^clickhouse/u, base(`ClickHouse`, `clickhouse`)],
    [/^influxdb/u, base(`InfluxDB`, `influxdb`)],
    [/^cassandra/u, base(`Cassandra`, `apachecassandra`)],
    [/^cockroach/u, base(`CockroachDB`, `cockroachlabs`)],
    [/^neo4j/u, base(`Neo4j`, `neo4j`)],
    [/^surrealdb/u, base(`SurrealDB`, `surrealdb`)],
    [/^elasticsearch/u, base(`Elasticsearch`, `elasticsearch`)],
    [/^opensearch/u, base(`OpenSearch`, `opensearch`)],
    [/^meilisearch/u, base(`Meilisearch`, `meilisearch`)],
    [/^qdrant/u, base(`Qdrant`, `qdrant`)],
    [/^milvus/u, base(`Milvus`, `milvus`)],
    [/^minio/u, base(`MinIO`, `minio`)],
    [/^rabbitmq/u, base(`RabbitMQ`, `rabbitmq`)],
    [/^kafka/u, base(`Kafka`, `apachekafka`)],
    [/^nats/u, base(`NATS`, `natsdotio`)],
    [/^(?:eclipse-)?mosquitto/u, base(`Mosquitto`, `eclipsemosquitto`)],
    [/^etcd/u, base(`etcd`, `etcd`)],
    [/^consul$/u, base(`Consul`, `consul`)],
    [/^cloudflared/u, base(`Cloudflare Tunnel`, `cloudflare`)],
    [/^traefik/u, base(`Traefik`, `traefikproxy`)],
    [/^caddy$/u, base(`Caddy`, `caddy`)],
    [/^nginx-proxy-manager/u, base(`Nginx Proxy Manager`, `nginx`)],
    [/^nginx/u, base(`Nginx`, `nginx`)],
    [/^haproxy/u, base(`HAProxy`, `haproxy`)],
    [/^envoy/u, base(`Envoy`, `envoyproxy`)],
    [/^(?:httpd|apache)$/u, base(`Apache`, `apache`)],
    [/^kong/u, base(`Kong`, `kong`)],
    [/^tailscale/u, base(`Tailscale`, `tailscale`)],
    [/^(?:wireguard|wg-easy)/u, base(`WireGuard`, `wireguard`)],
    [/^watchtower/u, base(`Watchtower`, `watchtower`)],
    [/^(?:node|nodejs)$/u, base(`Node.js`, `nodedotjs`)],
    [/^python/u, base(`Python`, `python`)],
    [/^php/u, base(`PHP`, `php`)],
    [/^bun$/u, base(`Bun`, `bun`)],
    [/^deno/u, base(`Deno`, `deno`)],
    [/^(?:docker|dind)$/u, base(`Docker`, `docker`)],
    [/^registry$/u, base(`Docker registry`, `docker`)],
    [/^alpine$/u, base(`Alpine`, `alpinelinux`)],
    [/^debian$/u, base(`Debian`, `debian`)],
    [/^ubuntu$/u, base(`Ubuntu`, `ubuntu`)],
    [/^(?:fluentd)/u, base(`Fluentd`, `fluentd`)],
    [/^fluent-bit/u, base(`Fluent Bit`, `fluentbit`)],
    [/^(?:opentelemetry-collector|otel)/u, base(`OpenTelemetry`, `opentelemetry`)],
    [/^grafana/u, app(`Grafana`, `grafana`)],
    [/^prometheus/u, app(`Prometheus`, `prometheus`)],
    [/^jaeger/u, app(`Jaeger`, `jaeger`)],
    [/^netdata/u, app(`Netdata`, `netdata`)],
    [/^uptime-kuma/u, app(`Uptime Kuma`, `uptimekuma`)],
    [/^sentry/u, app(`Sentry`, `sentry`)],
    [/^posthog/u, app(`PostHog`, `posthog`)],
    [/^plausible/u, app(`Plausible`, `plausibleanalytics`)],
    [/^umami/u, app(`Umami`, `umami`)],
    [/^matomo/u, app(`Matomo`, `matomo`)],
    [/^metabase/u, app(`Metabase`, `metabase`)],
    [/^wordpress/u, app(`WordPress`, `wordpress`)],
    [/^ghost$/u, app(`Ghost`, `ghost`)],
    [/^drupal/u, app(`Drupal`, `drupal`)],
    [/^joomla/u, app(`Joomla`, `joomla`)],
    [/^strapi/u, app(`Strapi`, `strapi`)],
    [/^directus/u, app(`Directus`, `directus`)],
    [/^n8n/u, app(`n8n`, `n8n`)],
    [/^node-red/u, app(`Node-RED`, `nodered`)],
    [/^temporal$/u, app(`Temporal`, `temporal`)],
    [/^nextcloud/u, app(`Nextcloud`, `nextcloud`)],
    [/^syncthing/u, app(`Syncthing`, `syncthing`)],
    [/^immich/u, app(`Immich`, `immich`)],
    [/^jellyfin/u, app(`Jellyfin`, `jellyfin`)],
    [/^plex$/u, app(`Plex`, `plex`)],
    [/^audiobookshelf/u, app(`Audiobookshelf`, `audiobookshelf`)],
    [/^calibre-web/u, app(`Calibre-Web`, `calibreweb`)],
    [/^sonarr/u, app(`Sonarr`, `sonarr`)],
    [/^radarr/u, app(`Radarr`, `radarr`)],
    [/^qbittorrent/u, app(`qBittorrent`, `qbittorrent`)],
    [/^transmission$/u, app(`Transmission`, `transmission`)],
    [/^deluge$/u, app(`Deluge`, `deluge`)],
    [/^paperless/u, app(`Paperless-ngx`, `paperlessngx`)],
    [/^mealie$/u, app(`Mealie`, `mealie`)],
    [/^actual-server/u, app(`Actual Budget`, `actualbudget`)],
    [/^bookstack/u, app(`BookStack`, `bookstack`)],
    [/^wiki$/u, app(`Wiki.js`, `wikidotjs`)],
    [/^outline$/u, app(`Outline`, `outline`)],
    [/^(?:home-assistant|homeassistant)/u, app(`Home Assistant`, `homeassistant`)],
    [/^zigbee2mqtt/u, app(`Zigbee2MQTT`, `zigbee2mqtt`)],
    [/^pihole/u, app(`Pi-hole`, `pihole`)],
    [/^adguardhome/u, app(`AdGuard Home`, `adguard`)],
    [/^homepage$/u, app(`Homepage`, `homepage`)],
    [/^gitea/u, app(`Gitea`, `gitea`)],
    [/^forgejo/u, app(`Forgejo`, `forgejo`)],
    [/^gitlab/u, app(`GitLab`, `gitlab`)],
    [/^jenkins/u, app(`Jenkins`, `jenkins`)],
    [/^drone$/u, app(`Drone`, `drone`)],
    [/^harbor$/u, app(`Harbor`, `harbor`)],
    [/^portainer/u, app(`Portainer`, `portainer`)],
    [/^keycloak/u, app(`Keycloak`, `keycloak`)],
    [/^authentik/u, app(`authentik`, `authentik`)],
    [/^authelia/u, app(`Authelia`, `authelia`)],
    [/^vaultwarden/u, app(`Vaultwarden`, `vaultwarden`)],
    [/^bitwarden/u, app(`Bitwarden`, `bitwarden`)],
    [/^vault$/u, app(`Vault`, `vault`)],
    [/^mattermost/u, app(`Mattermost`, `mattermost`)],
    [/^rocket\.?chat/u, app(`Rocket.Chat`, `rocketdotchat`)],
    [/^discourse/u, app(`Discourse`, `discourse`)],
    [/^ntfy/u, app(`ntfy`, `ntfy`)],
    [/^mautic/u, app(`Mautic`, `mautic`)],
    [/^odoo/u, app(`Odoo`, `odoo`)],
    [/^supabase/u, app(`Supabase`, `supabase`)],
    [/^appwrite/u, app(`Appwrite`, `appwrite`)],
    [/^pocketbase/u, app(`PocketBase`, `pocketbase`)],
    [/^(?:graphql-engine|hasura)/u, app(`Hasura`, `hasura`)],
    [/^ollama/u, app(`Ollama`, `ollama`)],
    [/^searxng/u, app(`SearXNG`, `searxng`)],
    [/^k6$/u, app(`k6`, `k6`)],
    [/^selenium/u, app(`Selenium`, `selenium`)],
    [/^adminer/u, app(`Adminer`, `adminer`)],
    [/^phpmyadmin/u, app(`phpMyAdmin`, `phpmyadmin`)],
];

export interface ImageName {
    /** The image's own name, the last part of its path; undefined for one known by its id alone. */
    readonly repo: string | undefined;
    /** Its tag as compose wrote it, without a digest. */
    readonly tag: string | undefined;
    /** The version a person compares, off the tag: "18.6" of `18.6-alpine3.24`. None for `latest`, a branch or a commit. */
    readonly version: string | undefined;
    readonly product: Product | undefined;
}

/** A commit or an image id: hex a person cannot read. A date written as a tag (`20261229`) is all digits, and is read. */
const HASH = /^(?:sha-?)?[0-9a-f]{7,64}$/u;
const isHash = (tag: string): boolean => HASH.test(tag) && !/^20\d{6}$/u.test(tag);

const versionOf = (tag: string | undefined): string | undefined =>
    tag === undefined || isHash(tag) ? undefined : /^v?(\d+(?:\.\d+)*)(?=$|[-_+])/u.exec(tag)?.[1];

export const imageOf = (image: string): ImageName => {
    const [reference = ``] = image.split(`@`);
    const last = reference.split(`/`).at(-1) ?? ``;
    const [repo = ``, tag] = last.split(`:`);
    // `sha256:77f5…` and a bare id: Docker's word for an image whose tag has moved on to another.
    if (repo === `` || repo === `sha256` || (isHash(repo) && !reference.includes(`/`))) {
        return { repo: undefined, tag: undefined, version: undefined, product: undefined };
    }
    return { repo, tag, version: versionOf(tag), product: PRODUCTS.find(([pattern]) => pattern.test(repo.toLowerCase()))?.[1] };
};

/** An image as a reader says it: "PostgreSQL 18.6", "Cloudflare Tunnel 2026.9.3", "shop-web". Undefined where only an id is known. */
export const imageWords = (image: string): string | undefined => {
    const { repo, version, product } = imageOf(image);
    const name = product?.name ?? repo;
    return name === undefined ? undefined : version === undefined ? name : `${name} ${version}`;
};

/** An image as compose names it, short: its tag kept, its registry and digest left out, an id cut to what tells two apart. */
export const imageLabel = (image: string): string => {
    const { repo, tag } = imageOf(image);
    if (repo === undefined) {
        return image.replace(/^.*@/u, ``).replace(/^sha256:/u, ``).slice(0, 12);
    }
    return tag === undefined ? repo : `${repo}:${tag}`;
};

// ---- a service's own glyph -------------------------------------------------------------------------------------------

// What a service does, by the words people name one with, for an image nobody knows by its mark: the repository's own
// `web`, `api`, `worker`. The first that matches; a name that says nothing is a plain box.
const KINDS: readonly (readonly [RegExp, IconName])[] = [
    [/(?:^|[-_])(?:migrat\w*|seed\w*|init|setup|bootstrap)(?:$|[-_\d])/u, `list-check`],
    [/(?:^|[-_])(?:db|database|postgres\w*|pg|sql|mysql|mariadb|mongo\w*|store)(?:$|[-_\d])/u, `database`],
    [/(?:^|[-_])(?:cache|redis|valkey|memcached)(?:$|[-_\d])/u, `memory`],
    [/(?:^|[-_])(?:ingress|proxy|relay|router|gateway|lb|balancer|tunnel|edge)(?:$|[-_\d])/u, `arrows-h`],
    [/(?:^|[-_])(?:guard|auth|sso|oidc|firewall)(?:$|[-_\d])/u, `shield`],
    [/(?:^|[-_])(?:cron|scheduler|timer|beat)(?:$|[-_\d])/u, `clock`],
    [/(?:^|[-_])(?:backups?|archive|snapshots?)(?:$|[-_\d])/u, `archive`],
    [/(?:^|[-_])(?:workers?|queue|jobs?|consumer|runner|sync|feed|controller)(?:$|[-_\d])/u, `cog`],
    [/(?:^|[-_])(?:mail|smtp|email|mailer)(?:$|[-_\d])/u, `envelope`],
    [/(?:^|[-_])(?:search|index\w*)(?:$|[-_\d])/u, `search`],
    [/(?:^|[-_])(?:metrics|monitor\w*|exporter|logs?|traces?|telemetry)(?:$|[-_\d])/u, `wave-pulse`],
    [/(?:^|[-_])(?:storage|files?|s3|bucket|media|uploads?)(?:$|[-_\d])/u, `folder`],
    [/(?:^|[-_])(?:docs?|wiki|documentation)(?:$|[-_\d])/u, `book`],
    [/(?:^|[-_])(?:ai|llm|model|embeddings?|inference)(?:$|[-_\d])/u, `sparkles`],
    [/(?:^|[-_])(?:bot|agent)(?:$|[-_\d])/u, `robot`],
    [/(?:^|[-_])(?:coturn|turn|stun|voice|calls?)(?:$|[-_\d])/u, `phone`],
    [/(?:^|[-_])(?:tests?|bench|load)(?:$|[-_\d])/u, `flask`],
    [/(?:^|[-_])(?:web|www|frontend|front|ui|site|client|dashboard|app|portal)(?:$|[-_\d])/u, `globe`],
    [/(?:^|[-_])(?:api|server|backend|back|service|core|rpc|graphql)(?:$|[-_\d])/u, `code`],
];

/** The glyph for what a service does, by its name. */
export const kindGlyph = (service: string): IconName => KINDS.find(([pattern]) => pattern.test(service.toLowerCase()))?.[1] ?? `box`;
