// SPDX-License-Identifier: GPL-3.0-only
const fingerprint = (n) =>
    JSON.stringify([n.start, n.end, n.midi, n.part, n.chorus, n.kind, n.scoring, n.lyric]);
export function markManualNotes(before, after) {
    const prior = new Set(before.map(fingerprint));
    for (const note of after)
        if (note.generatedBy && !prior.has(fingerprint(note))) note.manualEdited = true;
}
export function mergeGeneratedMelody(current, original, generated, preserve = true, range = null) {
    if (range) {
        const inside = (list) =>
            list
                .filter((n) => n.end > range.start && n.start < range.end)
                .map((n) => ({
                    ...n,
                    start: Math.max(n.start, range.start),
                    end: Math.min(n.end, range.end),
                }));
        const outside = current.flatMap((n) => [
            ...(n.start < range.start ? [{ ...n, end: Math.min(n.end, range.start) }] : []),
            ...(n.end > range.end ? [{ ...n, start: Math.max(n.start, range.end) }] : []),
        ]);
        const merged = mergeGeneratedMelody(
            inside(current),
            inside(original),
            inside(generated),
            preserve,
        );
        return {
            ...merged,
            notes: [...outside, ...merged.notes].sort((a, b) => a.start - b.start),
        };
    }
    if (!preserve) return { notes: structuredClone(generated), protectedCount: 0 };
    const prior = new Set(original.map(fingerprint)),
        present = new Set(current.map(fingerprint));
    const protectedNotes = current.filter(
        (n) =>
            n.manualEdited ||
            !n.generatedBy ||
            (!n.generatedFragment && !prior.has(fingerprint(n))),
    );
    // Include deleted/changed original intervals: a user's deletion is an edit.
    const regions = [...protectedNotes, ...original.filter((n) => !present.has(fingerprint(n)))];
    const added = [];
    for (const note of generated) {
        let pieces = [structuredClone(note)];
        for (const region of regions)
            pieces = pieces.flatMap((piece) => {
                if (piece.end <= region.start || piece.start >= region.end) return [piece];
                const fragments = [];
                if (piece.start < region.start)
                    fragments.push({ ...piece, end: region.start, generatedFragment: true });
                if (piece.end > region.end)
                    fragments.push({ ...piece, start: region.end, generatedFragment: true });
                return fragments;
            });
        added.push(...pieces.filter((n) => n.end - n.start > 1e-6));
    }
    return {
        notes: [...structuredClone(protectedNotes), ...added].sort((a, b) => a.start - b.start),
        protectedCount: protectedNotes.length,
        protectedRegions: regions.length,
    };
}
