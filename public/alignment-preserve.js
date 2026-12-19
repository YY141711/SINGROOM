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
export function alignmentReadingHints(line) {
    if (!line.readingManual || line.words?.length || !line.ruby?.length) return line;
    if (line.ruby.map(part => part.text).join('') !== line.text) return line;
    return {
        ...line,
        words: line.ruby.map(part => ({
            surface: part.text,
            reading: part.reading,
            reading_source: part.reading ? 'manual' : 'dictionary',
        })),
    };
}

export function keepManualReadings(result, original) {
    if (!original.readingManual || original.text !== result.text) return result;
    return { ...result, ruby: original.ruby, readingManual: true };
}

export function preserveUncertainAlignment(previous, lines) {
    return previous.map((old, i) => {
        if (old.kind === 'interlude') return old;
        const line = { ...old, timing_preserved: undefined, displayMatched: undefined,
            ...(lines[i] || { matched: false, confidence: null }) };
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
        return keepManualReadings(line, old);
    });
}
