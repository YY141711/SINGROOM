// SPDX-License-Identifier: GPL-3.0-only
// Unpitched consonants are not silence or wrong notes. Only neutralize bounded
// gaps enclosed by reliable, agreeing measurements on the same or adjacent reference notes.
// Never synthesize a pitch, and never excuse a whole unmeasured phrase.
export function unpitchedGaps(frames) {
    const measured = (f) => Number.isFinite(f?.midi) && (f.confidence ?? 1) >= 0.75 && !f.uncertain;
    const groups = new Map(),
        candidates = [];
    for (const f of frames) {
        const key = f.noteIndex ?? f.target;
        groups.set(key, (groups.get(key) || 0) + 1);
    }
    for (let i = 1; i < frames.length - 1; i++) {
        if (measured(frames[i])) continue;
        const start = i,
            left = frames[i - 1];
        while (i < frames.length && !measured(frames[i])) i++;
        const right = frames[i],
            gap = frames.slice(start, i),
            span = right?.t - left.t;
        if (!measured(left) || !measured(right) || span <= 0 || span > 0.2) continue;
        const same = left.noteIndex === right.noteIndex && left.target === right.target;
        const adjacent = Number.isInteger(left.noteIndex) && right.noteIndex === left.noteIndex + 1;
        if (
            (!same && !adjacent) ||
            Math.abs(left.midi - left.target - (right.midi - right.target)) > 0.9
        )
            continue;
        const floor = Math.max(0.0005, Math.min(left.rms || 0, right.rms || 0) * 0.12);
        if (
            gap.some(
                (f) =>
                    !(
                        (f.target === left.target && f.noteIndex === left.noteIndex) ||
                        (f.target === right.target && f.noteIndex === right.noteIndex)
                    ) ||
                    !Number.isFinite(f.rms) ||
                    f.rms < floor,
            )
        )
            continue;
        for (const key of new Set(gap.map((f) => f.noteIndex ?? f.target)))
            candidates.push({ gap: gap.filter((f) => (f.noteIndex ?? f.target) === key), key });
    }
    const used = new Map(),
        neutral = new Set();
    for (const { gap, key } of candidates) {
        const count = (used.get(key) || 0) + gap.length;
        if (count > (groups.get(key) || 0) * 0.25) continue;
        used.set(key, count);
        for (const f of gap) neutral.add(f);
    }
    return neutral;
}
