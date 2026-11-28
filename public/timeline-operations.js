// SPDX-License-Identifier: GPL-3.0-only
export const isRowReset = (c) => c?.kind === 'line-reset';
export const rowReset = (time) => ({
    kind: 'line-reset',
    text: '',
    start: time,
    end: time + 0.001,
    matched: true,
    readingManual: true,
    timing_source: 'manual',
});

// Fixed-size markers have a position, never a stretchable duration.
export function snapTime(time, anchors, tolerance) {
    let result = Math.max(0, time),
        distance = tolerance;
    for (const anchor of anchors)
        if (Number.isFinite(anchor) && anchor >= 0 && Math.abs(anchor - time) < distance) {
            result = anchor;
            distance = Math.abs(anchor - time);
        }
    return result;
}
export function snapMove(delta, edges, anchors, tolerance) {
    let best = delta,
        distance = tolerance;
    for (const edge of edges) {
        const value = snapTime(edge + delta, anchors, tolerance),
            difference = Math.abs(value - edge - delta);
        if (anchors.some((a) => Math.abs(a - edge - delta) < 1e-9)) return delta;
        if (difference < distance && difference > 1e-9) {
            best = value - edge;
            distance = difference;
        }
    }
    return best;
}
export function joinSelectedNotes(notes, indices, direction) {
    const result = structuredClone(notes),
        ordered = [...new Set(indices)]
            .filter((i) => result[i])
            .sort((a, b) => notes[a].start - notes[b].start || a - b);
    // Only close gaps between selected notes; overlaps are handled by the existing repair path.
    for (let i = 1; i < ordered.length; i++) {
        const previous = result[ordered[i - 1]],
            current = result[ordered[i]];
        if (
            current.start < previous.end ||
            notes.some(
                (n, j) => !ordered.includes(j) && n.start < current.start && n.end > previous.end,
            )
        )
            continue;
        if (direction === 'starts') current.start = previous.end;
        else if (direction === 'ends') previous.end = current.start;
        else throw Error('音符の連結方法を確認してください');
    }
    return result;
}
export function connectedCueBoundary(cues, lanes, pixels, scale, y, cueY, tolerance = 7) {
    for (let i = 0; i < cues.length; i++) {
        const a = cues[i];
        if (
            isRowReset(a) ||
            !Number.isFinite(a.end) ||
            y < cueY(i) ||
            y > cueY(i) + 42 ||
            Math.abs(a.end * scale - pixels) > tolerance
        )
            continue;
        const next = cues.findIndex(
            (b, j) =>
                j !== i &&
                !isRowReset(b) &&
                lanes[i] === lanes[j] &&
                Math.abs(b.start - a.end) < 0.00001 &&
                b.end > b.start &&
                b.end - a.start > 0.08,
        );
        if (next >= 0) return { previous: i, next };
    }
    return null;
}
