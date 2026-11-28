// SPDX-License-Identifier: GPL-3.0-only
import { cleanMidiOverlaps } from './midi-model.js';
export function splitNote(note, time) {
    if (!Number.isFinite(time) || time <= note.start || time >= note.end)
        throw Error('音符の内側を指定してください');
    return [
        { ...structuredClone(note), end: time },
        { ...structuredClone(note), start: time },
    ];
}
export function restoreMelodyRange(notes, reference, start, end) {
    if (!Number.isFinite(start + end) || start < 0 || end <= start)
        throw Error('復元区間の開始・終了を確認してください');
    if (!reference?.length)
        throw Error(
            '復元用のメロディがありません。MIDI/USTの読み込みまたはメロディ生成を行ってください',
        );
    const keep = [];
    for (const n of notes) {
        if (n.end <= start || n.start >= end) keep.push(structuredClone(n));
        else {
            if (n.start < start) keep.push({ ...structuredClone(n), end: start });
            if (n.end > end) keep.push({ ...structuredClone(n), start: end });
        }
    }
    const source = reference
        .filter((n) => n.end > start && n.start < end)
        .map((n) => ({
            ...structuredClone(n),
            start: Math.max(start, n.start),
            end: Math.min(end, n.end),
        }));
    return cleanMidiOverlaps([...keep, ...source]).notes;
}
export function timelineZone(y, extraHeight = 0) {
    return y >= 170 + extraHeight ? 'note' : 'cue';
}
export function editedLyricsText(cues) {
    return cues
        .map((c) =>
            c.kind === 'line-reset'
                ? '↥ 行リセット'
                : c.kind === 'interlude'
                  ? '♪ 間奏'
                  : c.text || '',
        )
        .join('\n');
}
