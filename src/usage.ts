// A host figure's tone at thresholds an operator already thinks in: quiet under 75, worth noticing past it, acting on
// past 90. Undefined is the quiet case, which reads in the line's own ink. On its own, with no kit behind it, since the
// estate's arithmetic reads it too.
export const usageTone = (percent: number): `danger` | `warning` | undefined => {
    if (percent >= 90) {
        return `danger`;
    }
    return percent >= 75 ? `warning` : undefined;
};
