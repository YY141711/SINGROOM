// SPDX-License-Identifier: GPL-3.0-only
import { shiftTiming, visibleCue, progressAt, validateAlignedCues } from './alignment-model.js';
import { kanjiRuby } from './ruby-parts.js';
export const normalize = (s) =>
    String(s || '')
        .normalize('NFKC')
        .toLowerCase()
        .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96))
        .replace(/[\s・･]/g, '');
export function matches(song, query, field = 'all') {
    const keys =
        field === 'artist'
            ? ['artist', 'artistReading']
            : field === 'title'
              ? ['title', 'titleReading']
              : [
                    'title',
                    'titleReading',
                    'artist',
                    'artistReading',
                    'composer',
                    'lyricist',
                    'genre',
                ];
    const text = normalize(
        keys.map((k) => song[k] || '').join(' ') +
            (field === 'all'
                ? ' ' + (Array.isArray(song.tags) ? song.tags.join(' ') : String(song.tags || ''))
                : ''),
    );
    return query
        .trim()
        .split(/\s+/)
        .every((q) => text.includes(normalize(q)));
}
export const esc = (s) =>
    String(s ?? '').replace(
        /[&<>"']/g,
        (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
export function youtubeId(url) {
    try {
        const u = new URL(url);
        const id =
            u.hostname === 'youtu.be'
                ? u.pathname.slice(1)
                : ['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(u.hostname)
                  ? u.searchParams.get('v') || u.pathname.split('/')[2]
                  : null;
        return /^[\w-]{11}$/.test(id || '') ? id : null;
    } catch {
        return null;
    }
}
export function timestamp(s) {
    const a = s.trim().replace(',', '.').split(':').map(Number);
    return a.every(Number.isFinite) ? a.reduce((n, x) => n * 60 + x, 0) : NaN;
}
export function stamp(t) {
    const n = Math.max(0, t);
    return `${String(Math.floor(n / 60)).padStart(2, '0')}:${(n % 60).toFixed(3).padStart(6, '0')}`;
}
const clean = (s) =>
    s
        .replace(/<[^>]*>/g, '')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>');
export function parseCaptions(text) {
    const out = [];
    text = String(text || '').replace(/\r/g, '');
    if (/^\[Events\]/m.test(text)) {
        let fields = [];
        for (const line of text.split('\n')) {
            if (/^Format:/i.test(line))
                fields = line
                    .slice(line.indexOf(':') + 1)
                    .split(',')
                    .map((x) => x.trim().toLowerCase());
            if (!/^Dialogue:/i.test(line)) continue;
            const values = line.slice(line.indexOf(':') + 1).split(','),
                cols = fields.length
                    ? fields
                    : [
                          'layer',
                          'start',
                          'end',
                          'style',
                          'name',
                          'marginl',
                          'marginr',
                          'marginv',
                          'effect',
                          'text',
                      ],
                at = cols.indexOf('text'),
                body = values
                    .slice(at)
                    .join(',')
                    .replace(/\{[^}]*\}/g, '')
                    .replace(/\\[Nn]/g, '\n')
                    .replace(/\\h/g, ' '),
                start = timestamp(values[cols.indexOf('start')] || ''),
                end = timestamp(values[cols.indexOf('end')] || '');
            if (Number.isFinite(start) && Number.isFinite(end) && end >= start)
                out.push({ start, end, text: clean(body) });
        }
    } else if (text.includes('-->')) {
        for (const block of text.split(/\n\s*\n/)) {
            const lines = block.split('\n'),
                i = lines.findIndex((l) => l.includes('-->'));
            if (i < 0) continue;
            const parts = lines[i].split('-->').map((x) => x.trim().split(/\s/)[0]),
                start = timestamp(parts[0]),
                end = timestamp(parts[1]);
            if (Number.isFinite(start) && end >= start)
                out.push({ start, end, text: clean(lines.slice(i + 1).join('\n')) });
        }
    } else {
        const offset = Number(text.match(/\[offset:([+-]?\d+)\]/)?.[1] || 0) / 1000;
        for (const line of text.split('\n')) {
            const times = [...line.matchAll(/\[(\d+:\d+(?:\.\d+)?)\]/g)];
            if (!times.length) continue;
            const body = line.replace(/\[[^\]]*\]/g, '');
            for (const tm of times) {
                const start = timestamp(tm[1]) - offset,
                    words = [...body.matchAll(/<(\d+:\d+(?:\.\d+)?)>([^<]*)/g)].map((m) => ({
                        start: timestamp(m[1]) - offset,
                        text: m[2],
                    }));
                out.push({
                    start,
                    end: null,
                    text: clean(body),
                    ...(words.length
                        ? {
                              words: words.map((w, i) => ({
                                  ...w,
                                  surface: w.text,
                                  end: words[i + 1]?.start ?? null,
                              })),
                          }
                        : {}),
                });
            }
        }
    }
    return repairCaptionEnds(out);
}
export function repairCaptionEnds(items) {
    const out = items.map((c) => ({ ...c })).sort((a, b) => a.start - b.start);
    for (let i = 0; i < out.length; i++)
        if (out[i].end === null || out[i].end === out[i].start)
            out[i].end =
                out.slice(i + 1).find((c) => c.start > out[i].start)?.start ?? out[i].start + 5;
    for (const c of out) if (c.words) for (const w of c.words) if (w.end === null) w.end = c.end;
    return out;
}
export function effectiveCues(song) {
    const cues = song.cues || parseCaptions(song.lyricText),
        scale = Number(song.lyricScale) || 1,
        offset = Number(song.lyricOffset) || 0;
    return cues
        .map((c) => shiftTiming(c, scale, offset))
        .filter(visibleCue)
        .sort((a, b) => a.start - b.start);
}
export function captionAt(cues, t) {
    return cues.findLast((c) => c.start <= t && c.end > t && c.text);
}
export function captionProgress(cue, t) {
    if (!cue) return 0;
    if (
        cue.words?.some(
            (w) =>
                (w.matched !== false || (w.timing_preserved && w.displayMatched !== false)) &&
                Number.isFinite(w.start),
        )
    ) {
        const total =
            cue.words.reduce((s, w) => s + [...(w.surface ?? w.text ?? '')].length, 0) || 1;
        let done = 0;
        for (let i = 0; i < cue.words.length; i++) {
            const w = cue.words[i],
                end = w.end ?? cue.words[i + 1]?.start ?? cue.end,
                portion = Math.max(0, Math.min(1, (t - w.start) / Math.max(0.01, end - w.start)));
            done +=
                [...(w.surface ?? w.text ?? '')].length *
                (w.matched === false && (!w.timing_preserved || w.displayMatched === false)
                    ? 0
                    : portion);
        }
        return Math.min(1, done / total);
    }
    return Math.max(0, Math.min(1, (t - cue.start) / Math.max(0.01, cue.end - cue.start)));
}
export function twoPoint(a, b, x, y) {
    if (![a, b, x, y].every(Number.isFinite) || b <= a || y <= x)
        throw Error('2点はそれぞれ後の時刻が大きくなるよう入力してください');
    return { scale: (y - x) / (b - a), offset: x - (a * (y - x)) / (b - a) };
}
export function vocalBounds(song) {
    const cues = effectiveCues(song).filter((c) => c.text),
        notes = song.notes || [],
        starts = [...notes.map((n) => n.start), ...cues.map((c) => c.start)],
        ends = [...notes.map((n) => n.end), ...cues.map((c) => c.end)];
    return {
        start:
            song.vocalStart !== null && song.vocalStart !== undefined && song.vocalStart !== ''
                ? Number(song.vocalStart)
                : starts.length
                  ? Math.min(...starts)
                  : 0,
        end:
            song.vocalEnd !== null && song.vocalEnd !== undefined && song.vocalEnd !== ''
                ? Number(song.vocalEnd)
                : ends.length
                  ? Math.max(...ends)
                  : null,
    };
}
export const validateCues = validateAlignedCues;
export function rubyHTML(cue, enabled = true) {
    const prefix = cue.spaceBefore ? '&nbsp;' : '',
        suffix = cue.spaceAfter ? '&nbsp;' : '';
    let html;
    if (
        !enabled ||
        cue.chorus ||
        cue.section === 'chorus' ||
        !cue.ruby ||
        cue.ruby.map((p) => p.text).join('') !== cue.text
    )
        html = esc(cue.text);
    else
        html = cue.ruby
            .flatMap((p) => kanjiRuby(p.text, p.reading))
            .map((p) =>
                p.reading
                    ? '<ruby>' + esc(p.text) + '<rt>' + esc(p.reading) + '</rt></ruby>'
                    : esc(p.text),
            )
            .join('');
    return prefix + html + suffix;
}
