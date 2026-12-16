// The highlighting a file inside a container reads in, by its name; plain text for anything else.
const BY_EXTENSION: Readonly<Record<string, string>> = {
    yml: `yaml`,
    yaml: `yaml`,
    json: `json`,
    js: `javascript`,
    mjs: `javascript`,
    cjs: `javascript`,
    ts: `typescript`,
    py: `python`,
    sh: `shellscript`,
    bash: `shellscript`,
    toml: `toml`,
    ini: `ini`,
    conf: `ini`,
    md: `markdown`,
    html: `html`,
    css: `css`,
    sql: `sql`,
    go: `go`,
    rs: `rust`,
    xml: `xml`,
    log: `log`,
};
const BY_NAME: Readonly<Record<string, string>> = { dockerfile: `dockerfile`, "nginx.conf": `nginx`, caddyfile: `caddy` };

export const langOf = (name: string): string | undefined => {
    const lower = name.toLowerCase();
    const named = BY_NAME[lower];
    if (named !== undefined) {
        return named;
    }
    const dot = lower.lastIndexOf(`.`);
    return dot < 0 ? undefined : BY_EXTENSION[lower.slice(dot + 1)];
};
