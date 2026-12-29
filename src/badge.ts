import type { ViewBadge } from "@intentic/extension-api";
import { type Incident, incidentTooltip, topTier } from "./incidents";

// ONE BADGE, WHEREVER IT STANDS (2026-12-29, the owner: the numbers in the index counted what there is, and none of them
// was the one on the tile that had led there). The rail's tile, a row of the index and a computer's heading all wear this,
// each for its own part of the estate, so the number followed from the rail is found again at every step down to the stack
// it is about. Nothing on the page counts anything else.

/** The part of the estate a badge speaks for. */
export interface BadgeInput {
    /** What is new there since the reader last looked (incidents.ts, newsOf). */
    readonly news: readonly Incident[];
    /** The computers and Komodos nobody has been able to ask yet, by name. */
    readonly away?: readonly string[];
    readonly deploying?: number;
}

/**
 * The worst tier of news alone, counted: "2 down" beside "6 updates" is a 2, never an 8. With no news, a mark for what
 * can't be reached. A deploy under way turns beside either: "the fix is already going out" is what the reader of a red
 * number wants to know.
 */
export const badgeOf = ({ news, away = [], deploying = 0 }: BadgeInput): ViewBadge | undefined => {
    const shown = topTier(news);
    const [first] = shown;
    const said: ViewBadge | undefined =
        first !== undefined
            ? { count: shown.length, tone: first.tone, tooltip: incidentTooltip(shown) }
            : away.length > 0
              ? // Never `danger`: a network blip reading as "production is down" would burn the rail's one truly urgent colour.
                { mark: `exclamation-circle`, tone: `warning`, tooltip: `can't reach ${away.join(`, `)}` }
              : undefined;
    return deploying === 0 ? said : { ...said, running: `${deploying} deploying` };
};
