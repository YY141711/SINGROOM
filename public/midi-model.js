// SPDX-License-Identifier: GPL-3.0-only
// One scoring melody: keep later onsets, cut only the overlapping tail.
export function cleanMidiOverlaps(input) {
    const sorted = input
            .map((n, index) => ({ note: { ...n }, index }))
            .sort(
                (a, b) =>
                    a.note.start - b.note.start || b.note.end - a.note.end || a.index - b.index,
            ),
        notes = [],
        repairs = [];
    for (const { note, index } of sorted) {
        if (
            !Number.isFinite(note.start) ||
            !Number.isFinite(note.end) ||
            !Number.isFinite(note.midi) ||
            note.start < 0 ||
            note.end <= note.start ||
            note.end > 86400 ||
            note.midi < 0 ||
            note.midi > 127
        )
            throw Error(
                '音符 ' +
                    (index + 1) +
                    ' の開始・終了・音高を確認してください（開始 ' +
                    note.start +
                    ' 秒）',
            );
        const last = notes.at(-1);
        if (last?.start === note.start) {
            repairs.push({
                index: index + 1,
                start: note.start,
                end: note.end,
                midi: note.midi,
                action: '同時開始の音符を削除',
            });
            continue;
        }
        if (last && last.end > note.start) {
            repairs.push({
                index: last.originalIndex,
                start: note.start,
                end: last.end,
                midi: last.midi,
                action: '重なる末尾を削除',
            });
            last.end = note.start;
        }
        notes.push({ ...note, originalIndex: index + 1 });
    }
    return { notes: notes.map(({ originalIndex, ...n }) => n), repairs };
}
export function midiTime(t) {
    const m = Math.floor(t / 60);
    return String(m).padStart(2, '0') + ':' + (t - m * 60).toFixed(3).padStart(6, '0');
}
export function midiBytes(notes) {
    const vlq = (n) => {
            const a = [n & 127];
            while ((n >>= 7)) a.unshift((n & 127) | 128);
            return a;
        },
        events = [];
    for (const [i, n] of notes.entries()) {
        if (
            !Number.isFinite(n.start) ||
            !Number.isFinite(n.end) ||
            !Number.isFinite(n.midi) ||
            n.start < 0 ||
            n.end <= n.start ||
            n.end > 86400 ||
            n.midi < 0 ||
            n.midi > 127
        )
            throw Error('音符 ' + (i + 1) + ' が不正です（開始 ' + n.start + ' 秒）');
        const start = Math.round(n.start * 960),
            end = Math.max(start + 1, Math.round(n.end * 960));
        events.push(
            { t: start, b: [0x90, Math.round(n.midi), 100] },
            { t: end, b: [0x80, Math.round(n.midi), 0] },
        );
    }
    events.sort((a, b) => a.t - b.t || a.b[0] - b.b[0]);
    let last = 0,
        track = [0, 0xff, 0x51, 3, 7, 0xa1, 0x20];
    for (const e of events) {
        track.push(...vlq(e.t - last), ...e.b);
        last = e.t;
    }
    track.push(0, 0xff, 0x2f, 0);
    const header = [77, 84, 104, 100, 0, 0, 0, 6, 0, 0, 0, 1, 1, 224, 77, 84, 114, 107],
        size = track.length;
    return new Uint8Array([
        ...header,
        (size >>> 24) & 255,
        (size >>> 16) & 255,
        (size >>> 8) & 255,
        size & 255,
        ...track,
    ]);
}
