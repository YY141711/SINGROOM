// SPDX-License-Identifier: GPL-3.0-only
import { parseMIDI, parseUST } from './engine.js';
import { cleanMidiOverlaps } from './midi-model.js';
import { restoreMelodyRange } from './timeline-tools-model.js';
export async function melodyTracks(buffer, name, ustx) {
    if (buffer.byteLength > 20 * 1024 ** 2) throw Error('メロディデータは20MBまでです');
    if (!/\.(mid|midi|ust|ustx)$/i.test(name))
        throw Error('MIDI・UST・USTXファイルを選んでください');
    const tracks = /\.ustx$/i.test(name)
        ? await ustx(new TextDecoder().decode(buffer))
        : /\.ust$/i.test(name)
          ? parseUST(buffer)
          : parseMIDI(buffer);
    if (!tracks?.length) throw Error('有効な音符がありません');
    return tracks;
}
export function melodyOffset(notes, mode = 'replace', time = 0) {
    if (!notes.length) throw Error('取り込む音符がありません');
    if (mode === 'replace') return 0;
    if (mode !== 'insert' || !Number.isFinite(time) || time < 0)
        throw Error('取り込み位置を確認してください');
    return time - notes[0].start;
}
export function placeMelody(existing, incoming, mode = 'replace', time = 0) {
    const clean = cleanMidiOverlaps(incoming).notes,
        offset = melodyOffset(clean, mode, time);
    const placed = clean.map((n) => ({
        ...structuredClone(n),
        start: n.start + offset,
        end: n.end + offset,
    }));
    if (mode === 'replace') return placed;
    // Keep both sides of notes crossing the inserted region. Rest gaps inside the
    // imported phrase stay rests; they must not reveal the replaced old melody.
    return restoreMelodyRange(existing, placed, time, Math.max(...placed.map((n) => n.end)));
}
