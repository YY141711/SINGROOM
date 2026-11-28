// SPDX-License-Identifier: GPL-3.0-only
import YAML from 'yaml';
import { ignoredUstLyric } from './public/engine.js';
export function parseUstx(text) {
    if (typeof text !== 'string' || text.length > 8e6) throw Error('USTXは8MBまでです');
    const data = YAML.parse(text, { maxAliasCount: 20, uniqueKeys: true });
    if (!data || typeof data !== 'object' || !Array.isArray(data.voice_parts))
        throw Error('USTXのvoice_partsがありません');
    const resolution = Number(data.resolution) || 480,
        bpm = Number(data.bpm) || 120;
    if (resolution <= 0 || resolution > 96000 || bpm <= 0 || bpm > 1000)
        throw Error('USTXのBPM・解像度が不正です');
    const tempos = (data.tempos || []).map((t) => ({
        position: Number(t.position),
        bpm: Number(t.bpm),
    }));
    if (
        tempos.some(
            (t) =>
                !Number.isFinite(t.position) ||
                t.position < 0 ||
                !Number.isFinite(t.bpm) ||
                t.bpm <= 0 ||
                t.bpm > 1000,
        )
    )
        throw Error('USTXのテンポが不正です');
    tempos.sort((a, b) => a.position - b.position);
    function seconds(tick) {
        let last = 0,
            rate = bpm,
            time = 0;
        for (const t of tempos) {
            if (t.position > tick) break;
            time += (((t.position - last) / resolution) * 60) / rate;
            last = t.position;
            rate = t.bpm;
        }
        return time + (((tick - last) / resolution) * 60) / rate;
    }
    const tracks = new Map();
    let count = 0;
    for (const part of data.voice_parts) {
        const track = Number(part.track_no) || 0;
        if (!Number.isInteger(track) || track < 0 || track > 10000 || !Array.isArray(part.notes))
            throw Error('USTXのトラックが不正です');
        if (!tracks.has(track))
            tracks.set(track, {
                name: String(
                    data.tracks?.[track]?.track_name || part.name || 'USTX ' + (track + 1),
                ),
                notes: [],
            });
        for (const n of part.notes) {
            if (++count > 100000) throw Error('USTXの音符が多すぎます');
            const start = Number(part.position || 0) + Number(n.position),
                end = start + Number(n.duration),
                midi = Number(n.tone);
            if (
                !Number.isFinite(start + end + midi) ||
                start < 0 ||
                end <= start ||
                midi < 0 ||
                midi > 127
            )
                throw Error('USTXの音符 ' + count + ' の時刻・音高が不正です');
            const lyric = String(n.lyric || '');
            if (ignoredUstLyric(lyric)) continue;
            tracks.get(track).notes.push({
                start: seconds(start),
                end: seconds(end),
                midi,
                lyric,
                lengthTicks: Number(n.duration),
            });
        }
    }
    return [...tracks.values()]
        .map((t) => ({ ...t, notes: t.notes.sort((a, b) => a.start - b.start) }))
        .filter((t) => t.notes.length);
}
