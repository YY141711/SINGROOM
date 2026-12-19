// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeMicrophone, PitchTracker } from '../public/microphone.js';
import { parseUstx } from '../local-formats.mjs';
import { evaluate, parseUST } from '../public/engine.js';
import { unpitchedGaps } from '../public/scoring-observations.js';
import { melodyTracks, placeMelody } from '../public/melody-import.js';
import { midiBytes } from '../public/midi-model.js';
import { recentTags, tagChoices, rememberTags } from '../public/catalog.js';
import { guideAvailability, initialMelodyVolume } from '../public/guide-model.js';
import { timelineHarness } from './helpers/timeline-harness.mjs';
const notes = [{ start: 0, end: 4, midi: 60 }],
    frames = Array.from({ length: 100 }, (_, i) => ({
        t: i * 0.04,
        midi: 60,
        target: 60,
        noteIndex: 0,
        rms: 0.1,
        confidence: 0.99,
    }));
const gap = (length, extra = {}) =>
    frames.map((f, i) =>
        i >= 40 && i < 40 + length ? { ...f, midi: null, confidence: 0.1, rms: 0.06, ...extra } : f,
    );
test('Aperiodic consonants do not lower accuracy, coverage, long tone or score; no invented pitch', () => {
    const original = evaluate(frames, notes),
        gapped = gap(3),
        copy = structuredClone(gapped),
        result = evaluate(gapped, notes);
    assert.equal(result.accuracy, 100);
    assert.equal(result.coverage, 1);
    assert.equal(result.longTone, original.longTone);
    assert.ok(result.score >= original.score - 0.1);
    assert.equal(result.diagnostics.unpitchedConsonantFrames, 3);
    assert.deepEqual(gapped, copy);
    assert.equal(gapped[40].midi, null);
});
test('Silence, sustained noise, unstable boundaries, excessive gaps and unbounded ends remain measurable losses', () => {
    for (const f of [
        gap(3, { rms: 0 }),
        gap(9),
        gap(3).map((f, i) => (i >= 43 ? { ...f, midi: 63 } : f)),
        frames.map((f, i) => (i < 60 ? { ...f, midi: null } : f)),
        frames.map((f, i) => (i % 6 < 2 ? { ...f, midi: null, confidence: 0.1 } : f)),
    ])
        assert.ok(evaluate(f, notes).coverage < 1);
    assert.equal(evaluate(gap(3, { rms: 0 }), notes).diagnostics.unpitchedConsonantFrames, 0);
});
test('Consonant spanning adjacent notes retains pitch accuracy but does not excuse wrong pitch', () => {
    const ns = [
            { start: 0, end: 2, midi: 60 },
            { start: 2, end: 4, midi: 64 },
        ],
        fs = frames.map((f, i) => ({
            ...f,
            noteIndex: i < 50 ? 0 : 1,
            target: i < 50 ? 60 : 64,
            midi: i < 50 ? 60 : 64,
        }));
    for (const i of [49, 50, 51]) Object.assign(fs[i], { midi: null, confidence: 0, rms: 0.05 });
    assert.equal(evaluate(fs, ns).coverage, 1);
    assert.equal(unpitchedGaps(fs).size, 3);
    const wrong = fs.map((f) => ({ ...f, midi: f.midi === null ? null : f.midi + 3 }));
    assert.ok(evaluate(wrong, ns).accuracy < 10);
});
test('MIDI and UST imports share parsing, preserve VCV lyrics and tempo; USTX uses the local parser API', async () => {
    const ust = new TextEncoder().encode(
        '[#SETTING]\nTempo=120\n[#0000]\nLength=480\nLyric=br\nNoteNum=60\n[#0001]\nLength=480\nLyric=aが\nNoteNum=62',
    );
    const tr = await melodyTracks(ust.buffer, 'voice.ust');
    assert.equal(tr[0].notes.length, 1);
    assert.equal(tr[0].notes[0].lyric, 'aが');
    assert.equal(tr[0].notes[0].tempo, 120);
    const midi = await melodyTracks(
        midiBytes([{ start: 1, end: 2, midi: 67 }]).buffer,
        'voice.mid',
    );
    assert.equal(midi[0].notes[0].midi, 67);
    let passed;
    const x = await melodyTracks(
        new TextEncoder().encode('test').buffer,
        'voice.ustx',
        async (text) => {
            passed = text;
            return tr;
        },
    );
    assert.equal(x, tr);
    assert.equal(passed, 'test');
    await assert.rejects(() => melodyTracks(ust.buffer, 'wrong.txt'), /MIDI/);
});
test('Position import moves first note, retains rests and outside notes including crossing tails', () => {
    const old = [{ start: 1, end: 20, midi: 48 }],
        incoming = [
            { start: 2, end: 3, midi: 60, lyric: '歌', tempo: 90 },
            { start: 4, end: 5, midi: 62 },
        ];
    const result = placeMelody(old, incoming, 'insert', 8);
    assert.deepEqual(
        result.map((n) => [n.start, n.end, n.midi]),
        [
            [1, 8, 48],
            [8, 9, 60],
            [10, 11, 62],
            [11, 20, 48],
        ],
    );
    assert.equal(result[1].lyric, '歌');
    assert.equal(incoming[0].start, 2);
    assert.equal(placeMelody(old, incoming)[0].start, 2);
    assert.throws(() => placeMelody(old, incoming, 'insert', -1));
});
test('Recent tags show ten, search finds hidden tags; normalization and history deduplicate', () => {
    const db = {
        songs: Array.from({ length: 15 }, (_, i) => ({
            tags: ['タグ' + i],
            createdAt: '2026-10-' + String(i + 1).padStart(2, '0'),
        })),
        recentTags: ['タグ2', 'タグ1', '消えたタグ'],
    };
    assert.equal(tagChoices(db).length, 10);
    assert.equal(recentTags(db)[0], 'タグ2');
    assert.deepEqual(tagChoices(db, 'タグ14'), ['タグ14']);
    assert.deepEqual(rememberTags(['old', '＃ＲＯＣＫ'], ['rock', 'new']), ['rock', 'new', 'old']);
});
test('Guide controls are available only for actual data during performance, melody volume preserves legacy defaults', () => {
    assert.deepEqual(guideAvailability({ notes: [{}] }, 'playing'), { vocal: false, melody: true });
    assert.deepEqual(guideAvailability({ guideVocal: { url: '/media/a.wav' } }, 'playing'), {
        vocal: true,
        melody: false,
    });
    assert.deepEqual(guideAvailability({ notes: [{}] }, 'idle'), { vocal: false, melody: false });
    assert.equal(initialMelodyVolume({}, {}), 0.18);
    assert.equal(initialMelodyVolume({ guideVocal: { url: 'x' } }, {}), 0);
    assert.equal(initialMelodyVolume({}, { guide: false }, { melodyVolume: 0.8 }), 0);
    assert.equal(initialMelodyVolume({}, {}, { melodyVolume: 0.35 }), 0.35);
});
test('Timeline position import is one undo and preserves captions', async () => {
    const h = timelineHarness();
    await h.ctx.openTimeline();
    h.$('timelineImportMode').value = 'insert';
    h.$('timelineImportFollow').checked = false;
    h.$('timelineImportAt').value = '10';
    const data = midiBytes([{ start: 1, end: 2, midi: 70 }]);
    h.$('timelineMidiFile').files = [
        { name: 'import.mid', size: data.byteLength, arrayBuffer: async () => data.buffer },
    ];
    await h.$('timelineMidiFile').onchange();
    h.$('timelineMidiTrack').value = '0';
    await h.$('timelineImportTrack').onclick();
    h.$('timelineApply').onclick();
    assert.equal(h.saved().notes.at(-1).start, 10);
    h.$('timelineUndo').onclick();
    h.$('timelineApply').onclick();
    assert.equal(h.saved().notes.length, 2);
    assert.equal(h.saved().notes[0].start, 2);
});

test('Synthesized vowel-consonant-vowel reaches scoring with null measured pitches but no consonant coverage loss', () => {
    const mic = { tracker: new PitchTracker() },
        captured = [],
        rate = 48000;
    let random = 123;
    for (let i = 0; i < 60; i++) {
        const consonant = i >= 25 && i < 28;
        const samples = Float32Array.from({ length: 4096 }, (_, j) => {
            if (!consonant) return 0.12 * Math.sin((j * 2 * Math.PI * 220) / rate);
            random = (random * 1664525 + 1013904223) >>> 0;
            return (random / 2 ** 32 - 0.5) * 0.3;
        });
        const p = analyzeMicrophone(mic, samples, rate, { gate: 0.015 }, 57);
        captured.push({ ...p, t: i * 0.04, target: 57, noteIndex: 0 });
    }
    assert.ok(captured.slice(25, 28).every((f) => f.midi === null));
    const result = evaluate(captured, [{ start: 0, end: 2.4, midi: 57 }]);
    assert.ok(result.accuracy > 99);
    assert.equal(result.coverage, 1);
    assert.equal(result.diagnostics.unpitchedConsonantFrames, 3);
    assert.ok(result.longTone > 99);
});
test('USTX adapter uses existing local YAML parser including absolute part positions and tempo map', async () => {
    const buffer = new TextEncoder().encode(
        JSON.stringify({
            resolution: 480,
            bpm: 120,
            tracks: [{ track_name: '歌' }],
            voice_parts: [
                {
                    track_no: 0,
                    position: 480,
                    notes: [{ position: 0, duration: 480, tone: 60, lyric: 'aが' }],
                },
            ],
        }),
    ).buffer;
    const result = await melodyTracks(buffer, 'song.ustx', (text) => parseUstx(text));
    assert.equal(result[0].name, '歌');
    assert.equal(result[0].notes[0].start, 0.5);
    assert.equal(result[0].notes[0].end, 1);
    assert.equal(result[0].notes[0].lyric, 'aが');
});
// SPDX-License-Identifier: GPL-3.0-only
// Additional import regression: overlap locations use destination song time.
test('Position import reports cleaned overlaps at destination times and remains one undo', async () => {
    const h = timelineHarness();
    await h.ctx.openTimeline();
    h.$('timelineImportMode').value = 'insert';
    h.$('timelineImportFollow').checked = false;
    h.$('timelineImportAt').value = '10';
    const bytes = midiBytes([
        { start: 1, end: 3, midi: 60 },
        { start: 2, end: 4, midi: 62 },
    ]);
    h.$('timelineMidiFile').files = [
        { name: 'overlap.mid', size: bytes.byteLength, arrayBuffer: async () => bytes.buffer },
    ];
    await h.$('timelineMidiFile').onchange();
    h.$('timelineMidiTrack').value = '0';
    await h.$('timelineImportTrack').onclick();
    assert.equal(h.$('timelineRepairs').hidden, false);
    assert.ok(h.$('timelineRepairSummary').textContent.includes('1か所'));
    h.$('timelineApply').onclick();
    assert.equal(h.saved().notes.at(-1).start, 11);
    h.$('timelineUndo').onclick();
    h.$('timelineApply').onclick();
    assert.equal(h.saved().notes.length, 2);
});
