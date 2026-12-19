// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseUST, parseMIDI, lyrics, pitch, evaluate } from '../public/engine.js';
import {
    normalize,
    matches,
    parseCaptions,
    effectiveCues,
    captionAt,
    captionProgress,
    twoPoint,
    vocalBounds,
    validateCues,
} from '../public/model.js';
import { reading, ruby } from '../readings.mjs';
import {
    GENRES,
    genreOf,
    parseTags,
    catalogMatches,
    people,
    personMatches,
    personKey,
    songsForArtist,
} from '../public/catalog.js';
import { randomRecommendations, isUnsearched } from '../public/search-utils.js';
test('UST rests and tempo changes', () => {
    const b = new TextEncoder().encode(
        '[#SETTING]\nTempo=120\n[#0000]\nLength=480\nLyric=a\nNoteNum=60\n[#0001]\nLength=480\nLyric=R\n[#0002]\nTempo=60\nLength=480\nLyric=i\nNoteNum=62',
    ).buffer;
    assert.deepEqual(
        parseUST(b)[0].notes.map(({ start, end, midi }) => ({ start, end, midi })),
        [
            { start: 0, end: 0.5, midi: 60 },
            { start: 1, end: 2, midi: 62 },
        ],
    );
});
test('MIDI note duration and track', () => {
    const a = [
        77, 84, 104, 100, 0, 0, 0, 6, 0, 0, 0, 1, 1, 224, 77, 84, 114, 107, 0, 0, 0, 13, 0, 144, 60,
        100, 131, 96, 128, 60, 0, 0, 255, 47, 0,
    ];
    assert.deepEqual(parseMIDI(new Uint8Array(a).buffer)[0].notes, [
        { start: 0, end: 0.5, midi: 60 },
    ]);
});
test('LRC multi timestamp and SRT', () => {
    assert.equal(lyrics('[00:01.50][00:03.00]hello').length, 2);
    assert.deepEqual(lyrics('1\n00:00:02,250 --> 00:00:04,000\nhello'), [
        { time: 2.25, text: 'hello' },
    ]);
});
test('pitch sine 440 Hz and silence', () => {
    const a = Float32Array.from(
        { length: 2048 },
        (_, i) => 0.2 * Math.sin((i * 2 * Math.PI * 440) / 48000),
    );
    assert.ok(Math.abs(pitch(a, 48000).midi - 69) < 0.08);
    assert.equal(pitch(new Float32Array(2048), 48000).midi, null);
});
test('accurate singing outranks flat singing; silence invalid', () => {
    const notes = [{ start: 0, end: 3, midi: 60 }],
        f = Array.from({ length: 60 }, (_, i) => ({ t: i * 0.05, midi: 60, target: 60, rms: 0.1 }));
    const a = evaluate(f, notes),
        b = evaluate(
            f.map((x) => ({ ...x, midi: 58 })),
            notes,
        );
    assert.ok(a.score > b.score + 20);
    assert.equal(evaluate([], notes).valid, false);
    assert.equal(a.scoops, 0);
    assert.equal(a.vibratos.length, 0);
});
test('regular vibrato is recognized', () => {
    const notes = [{ start: 0, end: 3, midi: 60 }],
        f = Array.from({ length: 100 }, (_, i) => ({
            t: i * 0.03,
            midi: 60 + 0.3 * Math.sin(i * 0.03 * 2 * Math.PI * 5),
            target: 60,
            rms: 0.1,
        }));
    assert.equal(evaluate(f, notes).vibratos.length, 1);
});
test('hiragana search uses custom readings and normalizes width and katakana', () => {
    const s = {
        title: '夜空',
        titleReading: 'よぞら',
        artist: '初音ミク',
        artistReading: 'はつねみく',
    };
    assert.ok(matches(s, 'よぞら'));
    assert.ok(matches(s, 'ﾊﾂﾈﾐｸ', 'artist'));
    assert.ok(!matches(s, 'よぞら', 'artist'));
    assert.equal(normalize('ＡＢＣ　ミク'), 'abcみく');
});
test('optional Sudachi readings and manual fallback', async () => {
    const r = await ruby('夜空');
    if (r.readingAvailable) assert.equal(await reading('夜空'), 'よぞら');
    else assert.equal(r.text, '夜空');
    assert.equal(await reading('｜明日《あす》'), 'あす');
});
test('VTT explicit ends and LRC word timings', () => {
    const v = parseCaptions('WEBVTT\n\n00:01.000 --> 00:03.000\nTest');
    assert.deepEqual(v, [{ start: 1, end: 3, text: 'Test' }]);
    assert.equal(captionAt(v, 4), undefined);
    const c = parseCaptions('[00:01.00]<00:01.00>one<00:02.00>two\n[00:03.00]next');
    assert.equal(c[0].words.length, 2);
    assert.equal(captionProgress(c[0], 2), 0.5);
});
test('two anchors correct drift and offset', () => {
    const r = twoPoint(10, 110, 12, 117);
    assert.equal(r.scale, 1.05);
    assert.equal(r.offset, 1.5);
    const cues = effectiveCues({
        cues: [{ start: 10, end: 110, text: 'hello' }],
        lyricScale: r.scale,
        lyricOffset: r.offset,
    });
    assert.equal(cues[0].start, 12);
    assert.equal(cues[0].end, 117);
    assert.throws(() => twoPoint(1, 1, 3, 4));
});
test('vocal bounds prefer explicit overrides and validate subtitle times', () => {
    const s = {
        notes: [{ start: 5, end: 20, midi: 60 }],
        cues: [{ start: 6, end: 18, text: 'test' }],
    };
    assert.deepEqual(vocalBounds(s), { start: 5, end: 20 });
    assert.deepEqual(vocalBounds({ ...s, vocalStart: 1, vocalEnd: 30 }), { start: 1, end: 30 });
    assert.throws(() => validateCues([{ start: 2, end: 1, text: 'bad' }]));
});
test('furigana supports automatic and explicit readings', async () => {
    const r = await ruby('｜明日《あす》の夜空');
    assert.equal(r.text, '明日の夜空');
    assert.deepEqual(r.ruby[0], { text: '明日', reading: 'あす' });
    if (r.readingAvailable)
        assert.ok(r.ruby.some((p) => p.text === '夜空' && p.reading === 'よぞら'));
});
test('genres preserve specified ten categories and old songs remain selectable', () => {
    assert.equal(GENRES.length, 10);
    assert.deepEqual(GENRES, [
        'J-POP',
        '演歌',
        'アニメ',
        'ボーカロイド',
        'K-POP',
        'ロック',
        '洋楽',
        '童謡',
        '合唱',
        'その他',
    ]);
    assert.equal(genreOf({}), 'その他');
    assert.ok(catalogMatches({}, 'その他'));
    assert.ok(!catalogMatches({ genre: '演歌' }, 'J-POP'));
});
test('tags deduplicate and filter exactly', () => {
    assert.deepEqual(parseTags('定番, #デュエット、定番\n ROCK,rock'), [
        '定番',
        'デュエット',
        'ROCK',
    ]);
    assert.ok(catalogMatches({ genre: 'アニメ', tags: ['定番', 'デュエット'] }, 'アニメ', '定番'));
    assert.ok(!catalogMatches({ tags: ['定番曲'] }, '', '定番'));
    assert.ok(matches({ title: '曲', tags: ['デュエット'] }, 'でゅえっと'));
});
test('artist directory groups names without merging different artists with the same reading', () => {
    const songs = [
        { id: 1, artist: '初音ミク', artistReading: 'はつねみく' },
        { id: 2, artist: '初音ミク', artistReading: 'はつねみく' },
        { id: 3, artist: '別歌手', artistReading: 'はつねみく' },
        { id: 4, artist: '' },
    ];
    const list = people(songs);
    assert.equal(list.length, 2);
    const p = list.find((p) => p.name === '初音ミク');
    assert.equal(p.count, 2);
    assert.ok(personMatches(p, 'はつね'));
    assert.equal(songsForArtist(songs, p.key).length, 2);
    assert.equal(personKey(' ＡＢＣ '), 'abc');
});
test('known writers can be reused across lyricist and composer roles without double counting a song', () => {
    const list = people(
        [
            { lyricist: '作者A', composer: '作者A' },
            { lyricist: '作者B', composer: '作者A' },
        ],
        'composer',
    );
    assert.equal(list.find((p) => p.name === '作者A').count, 2);
    assert.equal(list.find((p) => p.name === '作者B').count, 1);
});
test('recommendations contain up to four distinct registered songs and do not mutate the library', () => {
    const songs = Array.from({ length: 8 }, (_, i) => ({ id: String(i) })),
        before = JSON.stringify(songs),
        out = randomRecommendations([...songs, songs[0]], 4, () => 0.25);
    assert.equal(out.length, 4);
    assert.equal(new Set(out.map((s) => s.id)).size, 4);
    assert.equal(JSON.stringify(songs), before);
    assert.equal(randomRecommendations(songs.slice(0, 2)).length, 2);
    assert.deepEqual(randomRecommendations([]), []);
});
test('recommendations hide during a query, genre/tag filter or artist profile', () => {
    assert.ok(isUnsearched('  ', '', '', ''));
    assert.ok(!isUnsearched('よぞら', '', '', ''));
    assert.ok(!isUnsearched('', 'アニメ', '', ''));
    assert.ok(!isUnsearched('', '', '定番', ''));
    assert.ok(!isUnsearched('', '', '', 'artist'));
});
test('caption validation accepts fine fractions while rejecting inverted intervals', () => {
    const cues = [{ start: 1.123456789123, end: 1.123456789456, text: 'fine' }];
    assert.deepEqual(validateCues(cues), cues);
    assert.equal(parseCaptions('[00:01.123456789]line')[0].start, 1.123456789);
    assert.throws(() => validateCues([{ start: 2, end: 1.99999999999, text: 'bad' }]));
});
