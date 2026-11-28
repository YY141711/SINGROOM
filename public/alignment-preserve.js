// SPDX-License-Identifier: GPL-3.0-only
const timing = ['start', 'end', 'displayAt'];
function keepTiming(result, old) {
    const r = { ...result };
    for (const key of timing) {
        if (old?.[key] !== undefined) r[key] = old[key];
        else delete r[key];
    }
    return r;
}
export function preserveUncertainAlignment(previous, lines) {
    return previous.map((old, i) => {
        const line = lines[i] || { ...old, matched: false, confidence: null };
        if (!old) return { ...line, matched: false, start: null, end: null };
        const uncertain =
            line.matched === false ||
            !Number.isFinite(line.confidence) ||
            line.status === 'partial' ||
            line.words?.some((w) => w.matched === false || !Number.isFinite(w.confidence));
        if (uncertain) {
            const r = keepTiming(line, old);
            r.text = old.text;
            r.ruby = structuredClone(old.ruby);
            r.timing_preserved = true;
            r.displayMatched =
                old.matched !== false || (old.timing_preserved && old.displayMatched !== false);
            if (line.matched !== false && Number.isFinite(line.confidence)) r.status = 'partial';
            r.words = (old.words || []).map((w, j) => ({
                ...structuredClone(w),
                matched: line.words?.[j]?.matched ?? false,
                confidence: line.words?.[j]?.confidence ?? null,
                timing_preserved: true,
                displayMatched:
                    w.matched !== false || (w.timing_preserved && w.displayMatched !== false),
            }));
            return r;
        }
        return {
            ...line,
            words: line.words?.map((w, j) =>
                w.matched === false || !Number.isFinite(w.confidence)
                    ? {
                          ...keepTiming(w, old.words?.[j]),
                          timing_preserved: true,
                          displayMatched: old.words?.[j]?.matched,
                      }
                    : w,
            ),
        };
    });
}
