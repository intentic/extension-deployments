import type { IntenticApi } from "@intentic/extension-api";
import { ref, toValue } from "vue";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bindHost } from "./host";
import { useRecordsWithin } from "./useEstate";

afterEach(() => {
    vi.useRealTimers();
});

describe(`the changes' records`, () => {
    // An open view reads them every half minute. A key that moved with the clock was a new cache entry each minute.
    it(`keeps one cache entry per window length, each read asking from where the window starts now`, async () => {
        vi.useFakeTimers();
        vi.setSystemTime(1_797_900_000_000);
        const asked: string[] = [];
        let read: { queryKey: unknown; queryFn: () => Promise<unknown> } | undefined;
        bindHost({
            sandbox: {
                key: (...parts: readonly string[]) => [`sandbox`, ...parts],
                query: (options: typeof read) => {
                    read = options;
                    return { loaded: ref({ state: `waiting` }), query: { data: ref(undefined) } };
                },
            },
            backend: {
                json: async (path: string) => {
                    asked.push(path);
                    return { records: [] };
                },
            },
        } as unknown as IntenticApi);
        const windowMs = ref(3_600_000);
        useRecordsWithin(() => windowMs.value, () => true);

        const first = toValue(read?.queryKey as never);
        await read?.queryFn();
        vi.setSystemTime(Date.now() + 5 * 60_000);
        await read?.queryFn();
        expect(toValue(read?.queryKey as never)).toEqual(first);
        expect(asked).toEqual([
            `environments/records?since=${1_797_900_000_000 - 3_600_000}`,
            `environments/records?since=${1_797_900_000_000 - 3_600_000 + 5 * 60_000}`,
        ]);

        windowMs.value = 24 * 3_600_000;
        expect(toValue(read?.queryKey as never)).not.toEqual(first);
    });
});
