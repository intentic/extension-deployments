// A stack's folder as a row says it: a home directory (Linux, a WSL distro, macOS, Windows, or root's) as `~`; anything
// else whole, since `/etc/komodo/stacks/…` or `/srv/…` says who put it there.
export const folderLabel = (folder: string): string =>
    folder.replace(/^(?:\/home\/[^/]+|\/Users\/[^/]+|\/root|[A-Za-z]:\\Users\\[^\\]+)(?=[\\/]|$)/u, `~`);
