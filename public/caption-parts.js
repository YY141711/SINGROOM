// SPDX-License-Identifier: GPL-3.0-only
export const CAPTION_PARTS = [
    { id: 'heart', symbol: '♥', name: '赤', color: '#ff0000' },
    { id: 'spade', symbol: '♠', name: '青', color: '#0070c8' },
    { id: 'diamond', symbol: '♦', name: '緑', color: '#007a50' },
    { id: 'club', symbol: '♣', name: '紫', color: '#8b3dc7' },
    { id: 'star', symbol: '★', name: '黄', color: '#a66700' },
];
export const captionPart = (id) => CAPTION_PARTS.find((p) => p.id === id) || null;
export function captionLanes(cues) {
    const lanes = [],
        ends = [];
    for (const { c, i } of cues
        .map((c, i) => ({ c, i }))
        .sort((a, b) => a.c.start - b.c.start || a.i - b.i)) {
        if (c.kind === 'line-reset') {
            lanes[i] = 0;
            continue;
        }
        let lane = Number.isInteger(c.lane)
            ? Math.max(0, Math.min(7, c.lane))
            : ends.findIndex((end) => end === undefined || end <= c.start);
        if (lane < 0) lane = ends.length;
        lane = Math.min(7, lane);
        lanes[i] = lane;
        ends[lane] = Math.max(ends[lane] || 0, c.end || 0);
    }
    return lanes;
}
export function interludeWindow(cues, time) {
    const sorted = [...cues].sort((a, b) => a.start - b.start);
    let from = -Infinity;
    for (const c of sorted.filter((c) => c.kind === 'interlude')) {
        const release = c.end - Math.min(1, (c.end - c.start) * 0.25);
        if (time >= release) {
            from = c.end;
            continue;
        }
        const prior = sorted.filter(
            (x) => x.kind !== 'interlude' && x.start >= from && x.start < c.start,
        );
        const last = prior.length ? Math.max(...prior.map((x) => x.end)) + 0.35 : c.start;
        return {
            interlude: time >= Math.min(c.end, last) && time < release,
            from,
            to: c.start,
            release,
        };
    }
    return { interlude: false, from, to: Infinity };
}
