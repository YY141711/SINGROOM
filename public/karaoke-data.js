// SPDX-License-Identifier: GPL-3.0-only
import { parseCaptions } from './model.js';
// Share timing only. Strict field allowlists prevent accidental lyric/pitch leaks.
const PARTS = ['main', 'backing', 'harmony', 'duet', 'spoken', 'adlib'];
const SECTIONS = ['verse', 'pre_chorus', 'chorus', 'bridge', 'intro', 'outro', 'interlude'];
const finiteTime = (v, nullable = false) =>
    (nullable && v === null) || (Number.isFinite(v) && v >= 0 && v <= 86400);
function object(value, allowed) {
    if (
        !value ||
        typeof value !== 'object' ||
        Array.isArray(value) ||
        Object.keys(value).some((k) => !allowed.includes(k))
    )
        throw Error('OKMに未対応の項目があります（歌詞・音源・音程は格納できません）');
}
function span(x) {
    if (
        !finiteTime(x.start, true) ||
        !finiteTime(x.end, true) ||
        (x.start === null) !== (x.end === null) ||
        (x.start !== null && x.end <= x.start)
    )
        throw Error('OKMの開始・終了時刻を確認してください');
}
function index(x) {
    if (!Number.isSafeInteger(x) || x < 0 || x > 1000000)
        throw Error('OKMのインデックスが不正です');
}
export function validateOkm(data) {
    object(data, ['format', 'formatVersion', 'duration', 'lines', 'tokens', 'sections', 'license']);
    if (data.format !== 'SINGROOM-OKM' || data.formatVersion !== 1 || !finiteTime(data.duration))
        throw Error('OKMの形式・バージョン・長さが不正です');
    for (const key of ['lines', 'tokens', 'sections'])
        if (!Array.isArray(data[key]) || data[key].length > 30000)
            throw Error('OKMの項目数が不正です');
    const seenLines = new Set(),
        seenTokens = new Set();
    for (const x of data.lines) {
        object(x, [
            'index',
            'start',
            'end',
            'matched',
            'confidence',
            'section',
            'part',
            'lane',
            'lineBreak',
            'displayAt',
            'scoring',
            'effect',
            'spaceBefore',
            'spaceAfter',
            'lineReset',
        ]);
        index(x.index);
        if (seenLines.has(x.index)) throw Error('OKMの行番号が重複しています');
        seenLines.add(x.index);
        span(x);
        if (x.section !== undefined && !SECTIONS.includes(x.section))
            throw Error('区間の種類が不正です');
        if (
            x.part !== undefined &&
            !['', 'heart', 'spade', 'diamond', 'club', 'star', ...PARTS].includes(x.part)
        )
            throw Error('パートが不正です');
        if (x.lane !== undefined && (!Number.isInteger(x.lane) || x.lane < 0 || x.lane > 7))
            throw Error('段が不正です');
        if (x.effect !== undefined && !['progress', 'static', 'fade'].includes(x.effect))
            throw Error('表示効果が不正です');
        if (x.displayAt !== undefined && !finiteTime(x.displayAt, true))
            throw Error('表示時刻が不正です');
        if (
            x.confidence !== undefined &&
            x.confidence !== null &&
            (!Number.isFinite(x.confidence) || x.confidence < 0 || x.confidence > 1)
        )
            throw Error('信頼度が不正です');
        for (const k of [
            'matched',
            'scoring',
            'lineBreak',
            'spaceBefore',
            'spaceAfter',
            'lineReset',
        ])
            if (x[k] !== undefined && typeof x[k] !== 'boolean')
                throw Error('OKMのフラグが不正です');
    }
    for (const x of data.tokens) {
        object(x, [
            'index',
            'lineIndex',
            'tokenIndex',
            'start',
            'end',
            'part',
            'scoring',
            'matched',
            'confidence',
            'mora',
            'phonemes',
        ]);
        index(x.index);
        index(x.lineIndex);
        index(x.tokenIndex);
        if (seenTokens.has(x.index) || !seenLines.has(x.lineIndex))
            throw Error('OKMの単語番号が重複または行が未定義です');
        seenTokens.add(x.index);
        span(x);
        if (x.part !== undefined && !PARTS.includes(x.part)) throw Error('歌唱役割が不正です');
        for (const k of ['scoring', 'matched'])
            if (x[k] !== undefined && typeof x[k] !== 'boolean')
                throw Error('OKMのフラグが不正です');
        if (
            x.confidence !== undefined &&
            x.confidence !== null &&
            (!Number.isFinite(x.confidence) || x.confidence < 0 || x.confidence > 1)
        )
            throw Error('信頼度が不正です');
        for (const key of ['mora', 'phonemes'])
            if (x[key] !== undefined) {
                if (!Array.isArray(x[key]) || x[key].length > 1000)
                    throw Error('細分時刻が不正です');
                for (const unit of x[key]) {
                    object(unit, ['index', 'start', 'end']);
                    index(unit.index);
                    span(unit);
                }
            }
    }
    for (const x of data.sections) {
        object(x, ['type', 'start', 'end']);
        if (!SECTIONS.includes(x.type)) throw Error('区間の種類が不正です');
        span(x);
    }
    if (data.license !== undefined) {
        object(data.license, ['name', 'author', 'url']);
        for (const [k, v] of Object.entries(data.license)) {
            if (typeof v !== 'string' || v.length > 500) throw Error('データライセンスが不正です');
            if (k === 'url' && v && !/^https?:\/\/[^\s]+$/.test(v))
                throw Error('ライセンスURLが不正です');
        }
    }
    return structuredClone(data);
}
const pick = (value, keys) =>
    Object.fromEntries(keys.filter((k) => value[k] !== undefined).map((k) => [k, value[k]]));
const timeOf = (x) =>
    Number.isFinite(x.start) && Number.isFinite(x.end) && x.end > x.start
        ? { start: x.start, end: x.end }
        : { start: null, end: null };
export function splitKaraoke(song) {
    const cues = song.cues || parseCaptions(song.lyricText),
        lines = [],
        tokens = [],
        sections = [],
        lyrics = [];
    for (const [i, c] of cues.entries()) {
        const section = c.kind === 'interlude' ? 'interlude' : c.chorus ? 'chorus' : c.section;
        const line = {
            index: i,
            ...timeOf(c),
            ...(c.kind === 'line-reset' ? { lineReset: true } : {}),
            ...pick(c, [
                'matched',
                'confidence',
                'part',
                'lane',
                'lineBreak',
                'displayAt',
                'scoring',
                'spaceBefore',
                'spaceAfter',
                'lineReset',
            ]),
            ...(section ? { section } : {}),
            effect: c.effect || (c.chorus ? 'static' : 'progress'),
        };
        lines.push(line);
        if (section && line.start !== null)
            sections.push({ type: section, start: line.start, end: line.end });
        const words = c.words || [],
            documentLine = structuredClone(c);
        for (const key of [
            'start',
            'end',
            'confidence',
            'matched',
            'kind',
            'chorus',
            'section',
            'part',
            'lane',
            'lineBreak',
            'displayAt',
            'scoring',
            'effect',
            'spaceBefore',
            'spaceAfter',
            'lineReset',
        ])
            delete documentLine[key];
        documentLine.index = i;
        documentLine.words = words.map((w, j) => {
            const word = structuredClone(w);
            for (const key of ['start', 'end', 'confidence', 'matched', 'part', 'scoring'])
                delete word[key];
            for (const key of ['mora', 'phonemes'])
                if (word[key])
                    word[key] = word[key].map((u) => pick(u, ['text', 'phoneme', 'reading']));
            word.index = j;
            return word;
        });
        lyrics.push(documentLine);
        for (const [j, w] of words.entries()) {
            const token = {
                index: tokens.length,
                lineIndex: i,
                tokenIndex: j,
                ...timeOf(w),
                ...pick(w, ['matched', 'confidence', 'scoring', 'part']),
            };
            for (const key of ['mora', 'phonemes'])
                if (w[key]) token[key] = w[key].map((u, index) => ({ index, ...timeOf(u) }));
            tokens.push(token);
        }
    }
    const karaoke = validateOkm({
        format: 'SINGROOM-OKM',
        formatVersion: 1,
        duration: Number(song.duration) || 0,
        lines,
        tokens,
        sections,
        ...(song.dataLicense ? { license: song.dataLicense } : {}),
    });
    const pitch = structuredClone(song.notes || []).map((n) => {
        delete n.lyric;
        return n;
    });
    return {
        lyrics: {
            format: 'SINGROOM-LYRICS-LOCAL',
            version: 1,
            lines: lyrics,
            rawText: song.lyricText || '',
            melodyLyrics: (song.melodyOriginal || []).map((n) => n.lyric || ''),
            noteLyrics: (song.notes || []).map((n, index) => ({ index, lyric: n.lyric || '' })),
        },
        karaoke,
        pitch: {
            format: 'SINGROOM-PITCH-LOCAL',
            version: 1,
            notes: pitch,
            ...(song.pitchAnalysis ? { analysis: structuredClone(song.pitchAnalysis) } : {}),
            originalNotes: structuredClone(song.melodyOriginal || []).map((n) => {
                delete n.lyric;
                return n;
            }),
        },
        media: {
            format: 'SINGROOM-MEDIA-LOCAL',
            version: 1,
            ...pick(song, [
                'type',
                'url',
                'visual',
                'analysisSource',
                'vocalAnalysisSource',
                'instrumentalSource',
                'guideVocal',
                'scoreSource',
            ]),
        },
    };
}
export function joinKaraoke(document, metadata, pitch) {
    const okm = validateOkm(metadata),
        lineMap = new Map(okm.lines.map((x) => [x.index, x]));
    const cues = (document.lines || []).map((l, i) => {
        const m = lineMap.get(l.index ?? i);
        if (!m) throw Error('歌詞とOKMの行数・番号が一致しません');
        const c = { ...structuredClone(l), ...m };
        delete c.index;
        if (['interlude', 'chorus'].includes(m.section)) delete c.section;
        if (m.lineReset) c.kind = 'line-reset';
        delete c.lineReset;
        if (m.section === 'interlude') c.kind = 'interlude';
        if (m.section === 'chorus') c.chorus = true;
        c.words = (l.words || []).map((w, j) => {
            const t = okm.tokens.find(
                (t) => t.lineIndex === m.index && t.tokenIndex === (w.index ?? j),
            );
            if (!t) throw Error('歌詞とOKMの単語数・番号が一致しません');
            const word = { ...structuredClone(w), ...t };
            delete word.index;
            delete word.lineIndex;
            delete word.tokenIndex;
            for (const key of ['mora', 'phonemes'])
                if (t[key]) word[key] = t[key].map((u) => ({ ...w[key]?.[u.index], ...u }));
            return word;
        });
        return c;
    });
    if (cues.length !== okm.lines.length) throw Error('歌詞とOKMの行数が一致しません');
    return {
        cues,
        lyricText: document.rawText || '',
        melodyOriginal: structuredClone(pitch?.originalNotes || []).map((n, i) => ({
            ...n,
            ...(document.melodyLyrics?.[i] ? { lyric: document.melodyLyrics[i] } : {}),
        })),
        notes: structuredClone(pitch?.notes || []).map((n, index) => ({
            ...n,
            ...(document.noteLyrics?.[index]?.lyric
                ? { lyric: document.noteLyrics[index].lyric }
                : {}),
        })),
        ...(pitch?.analysis ? { pitchAnalysis: structuredClone(pitch.analysis) } : {}),
        duration: okm.duration,
        ...(okm.license ? { dataLicense: okm.license } : {}),
    };
}
