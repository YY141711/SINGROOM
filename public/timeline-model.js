// SPDX-License-Identifier: GPL-3.0-only
export function retimeNotes(notes, from, to, anchor = 0, offset = 0) {
    if (![from, to, anchor, offset].every(Number.isFinite) || from <= 0 || to <= 0)
        throw Error('BPMと補正値を確認してください');
    const scale = from / to;
    const result = notes.map((n) => ({
        ...n,
        start: anchor + (n.start - anchor) * scale + offset,
        end: anchor + (n.end - anchor) * scale + offset,
        ...(n.tempo ? { tempo: n.tempo / scale } : {}),
    }));
    if (result.some((n) => n.start < 0 || n.end <= n.start))
        throw Error('補正後の音符が0秒より前になります');
    return result;
}
export function scaleNoteRange(notes, start, end) {
    if (!notes.length) return [];
    const oldStart = Math.min(...notes.map((n) => n.start)),
        oldEnd = Math.max(...notes.map((n) => n.end));
    if (!Number.isFinite(start + end) || start < 0 || end <= start || oldEnd <= oldStart)
        throw Error('伸縮する範囲を確認してください');
    const factor = (end - start) / (oldEnd - oldStart);
    return notes.map((n) => ({
        ...n,
        start: start + (n.start - oldStart) * factor,
        end: start + (n.end - oldStart) * factor,
        ...(n.tempo ? { tempo: n.tempo / factor } : {}),
    }));
}
export function recognizedNotes(frames, from) {
    const out = [];
    for (const f of frames) {
        if (
            f.t < from ||
            (!Number.isFinite(f.midi) && !Number.isFinite(f.displayMidi)) ||
            !Number.isFinite(f.target) ||
            f.noteIndex < 0
        )
            continue;
        const value = Number.isFinite(f.displayMidi) ? f.displayMidi : f.midi,
            midi =
                out.at(-1)?.noteIndex === f.noteIndex && Math.abs(value - out.at(-1).midi) < 0.65
                    ? out.at(-1).midi
                    : Math.round(value),
            error = Number.isFinite(f.target) ? Math.abs(value - f.target) : 2,
            matched = error <= 0.6,
            last = out.at(-1);
        if (
            last &&
            last.midi === midi &&
            last.matched === matched &&
            last.error <= 1.2 === error <= 1.2 &&
            last.noteIndex === f.noteIndex &&
            f.t - last.end < 0.07
        )
            last.end = f.t + 0.025;
        else {
            if (last) last.end = Math.min(last.end, f.t);
            out.push({
                start: f.t,
                end: f.t + 0.025,
                midi,
                matched,
                error,
                noteIndex: f.noteIndex,
            });
        }
    }
    return out;
}

export function melodyCenter(notes, time, key, current, elapsed = 16) {
    const active = notes.find((n) => n.start <= time && time < n.end),
        next = notes.find((n) => n.start >= time),
        target = (active || next)?.midi + key;
    if (!Number.isFinite(target)) return Number.isFinite(current) ? current : 60;
    if (!Number.isFinite(current)) return target;
    const alpha = 1 - Math.exp(-Math.max(0, Math.min(100, elapsed)) / 180);
    return current + (target - current) * alpha;
}
