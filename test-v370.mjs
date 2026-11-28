// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { pitch, evaluate } from './public/engine.js';
import { noteAt } from './public/microphone.js';
import { scoringPolicy, pitchJudgement, VoiceOnsets } from './public/scoring-policy.js';
import { mergeGeneratedMelody, markManualNotes } from './public/melody-reference.js';
import { splitKaraoke, joinKaraoke } from './public/karaoke-data.js';
import { scoreAiFrames } from './public/ai-scoring-model.js';

const tone = (hz) =>
    Float32Array.from({ length: 4096 }, (_, i) => 0.15 * Math.sin((2 * Math.PI * hz * i) / 48000));
const notes = [{ start: 0, end: 4, midi: 60 }];
const frames = Array.from({ length: 100 }, (_, i) => ({
    t: i * 0.04,
    midi: 60,
    rawMidi: 60,
    target: 60,
    noteIndex: 0,
    confidence: 0.99,
    rms: 0.1,
}));
test('Pitch range handles low and high fundamentals without reference attraction', () => {
    for (const hz of [45, 55, 110, 440, 1400, 1800]) {
        const p = pitch(tone(hz), 48000, 0.015, 40);
        assert.ok(Math.abs(p.midi - (69 + 12 * Math.log2(hz / 440))) * 100 < 15, `${hz}Hz`);
    }
    assert.equal(pitch(new Float32Array(4096), 48000).midi, null);
    for (const hz of [2200, 2800, 3500, 4000]) {
        const p = pitch(tone(hz), 48000, 0.015, 40);
        assert.ok(
            Math.abs(p.midi - (69 + 12 * Math.log2(hz / 440))) * 100 < 50,
            `${hz}Hz high range`,
        );
    }
});
test('Cent judgments are ordered, configurable and separate from raw voice range', () => {
    const policy = scoringPolicy();
    assert.deepEqual(
        [12, 24, 49, 99, 101].map((c) => pitchJudgement(c, policy)),
        ['perfect', 'great', 'good', 'ok', 'miss'],
    );
    assert.throws(() => scoringPolicy({ great: 5 }), /order/);
    const down = evaluate(
        frames.map((f) => ({ ...f, midi: 48, rawMidi: 48 })),
        notes,
    );
    assert.equal(down.accuracy, 100);
    assert.deepEqual(down.range, [48, 48]);
    assert.ok(
        evaluate(
            frames.map((f) => ({ ...f, midi: 48 })),
            notes,
            0,
            false,
        ).accuracy < 1,
    );
});
test('Wrong pitch does not also lose rhythm points, while real delay remains penalized', () => {
    const correct = evaluate(frames, notes),
        wrong = evaluate(
            frames.map((f) => ({ ...f, midi: 61, rawMidi: 61 })),
            notes,
        );
    assert.equal(wrong.rhythm, correct.rhythm);
    assert.ok(wrong.accuracy < correct.accuracy);
    const late = evaluate(
        frames.map((f) => ({ ...f, midi: f.t < 0.3 ? null : 60 })),
        notes,
    );
    assert.ok(late.rhythm < correct.rhythm);
    assert.ok(Math.abs(evaluate(frames, notes, 0, true, { onsets: [-0.3] }).rhythm - 64.8) < 1e-8);
});
test('Regular vibrato is distinguished from irregular pitch instability', () => {
    const vibrato = frames.map((f) => ({
        ...f,
        midi: 60 + 0.55 * Math.sin(2 * Math.PI * 5 * f.t),
        rawMidi: 60 + 0.55 * Math.sin(2 * Math.PI * 5 * f.t),
    }));
    const unstable = frames.map((f, i) => ({
        ...f,
        midi: 60 + (Math.sin(i * 1.71) + Math.sin(i * 0.37)) * 0.4,
        rawMidi: 60 + (Math.sin(i * 1.71) + Math.sin(i * 0.37)) * 0.4,
    }));
    const a = evaluate(vibrato, notes),
        b = evaluate(unstable, notes);
    assert.ok(a.stability > b.stability);
    assert.ok(a.vibratos[0].confidence >= 0.72);
    assert.equal(b.vibratos.length, 0);
});
test('Low-confidence references are excluded from live and AI scoring unless manually edited', () => {
    const low = [{ ...notes[0], confidence: 0.1 }];
    assert.equal(noteAt(low, 1), -1);
    assert.equal(evaluate(frames, low).valid, false);
    assert.equal(scoreAiFrames(frames, low, [{ start: 0, end: 4, key: 0, tempo: 1 }]).valid, false);
    low[0].manualEdited = true;
    assert.equal(noteAt(low, 1), 0);
    assert.equal(evaluate(frames, low).valid, true);
    assert.equal(evaluate(frames, [{ ...notes[0], chorus: true }]).valid, false);
});
test('Expression is invariant under global microphone gain when all frames remain measurable', () => {
    const shaped = frames.map((f, i) => ({ ...f, rms: 0.03 + ((i % 25) / 25) * 0.07 }));
    const a = evaluate(shaped, notes),
        b = evaluate(
            shaped.map((f) => ({ ...f, rms: f.rms * 4 })),
            notes,
        );
    assert.ok(Math.abs(a.dynamic - b.dynamic) < 1e-8);
});
test('Voice-onset release ignores short consonants, supports pause/seek and retains real new entries', () => {
    const a = new VoiceOnsets();
    for (const [t, rms] of [
        [0, 0.1],
        [0.04, 0],
        [0.08, 0.1],
        [0.12, 0],
        [0.24, 0],
        [0.28, 0.1],
    ])
        a.observe(t, rms, 0.015);
    assert.deepEqual(a.times, [0, 0.28]);
    a.truncate(0.2);
    assert.deepEqual(a.times, [0]);
});
test('Regeneration keeps changed and deleted notes, fills only unprotected intervals', () => {
    const original = [
        { start: 0, end: 1, midi: 60, generatedBy: 'test' },
        { start: 1, end: 2, midi: 62, generatedBy: 'test' },
    ];
    const current = [{ ...original[0], midi: 61 }];
    markManualNotes(original, current);
    assert.equal(current[0].manualEdited, true);
    const merged = mergeGeneratedMelody(current, original, [
        { start: 0, end: 3, midi: 64, generatedBy: 'test' },
    ]);
    assert.deepEqual(
        merged.notes.map((n) => [n.start, n.end, n.midi]),
        [
            [0, 1, 61],
            [2, 3, 64],
        ],
    );
    const replace = mergeGeneratedMelody(
        current,
        original,
        [{ start: 0, end: 3, midi: 64 }],
        false,
    );
    assert.equal(replace.notes.length, 1);
    assert.equal(replace.notes[0].midi, 64);
});
test('Range re-analysis preserves every note outside the selected interval', () => {
    const current = [{ start: 0, end: 4, midi: 60, generatedBy: 'test' }];
    const merged = mergeGeneratedMelody(current, current, [{ start: 1, end: 3, midi: 62 }], false, {
        start: 1,
        end: 3,
    });
    assert.deepEqual(
        merged.notes.map((n) => [n.start, n.end, n.midi]),
        [
            [0, 1, 60],
            [1, 3, 62],
            [3, 4, 60],
        ],
    );
});
test('Detailed F0 metadata remains local and never enters shared OKM', () => {
    const song = {
        notes,
        pitchAnalysis: { url: '/media/pitch-' + 'a'.repeat(24) + '.json', model: { name: 'test' } },
        cues: [],
    };
    const parts = splitKaraoke(song);
    assert.deepEqual(parts.pitch.analysis, song.pitchAnalysis);
    assert.equal(JSON.stringify(parts.karaoke).includes('pitch-'), false);
    assert.deepEqual(
        joinKaraoke(parts.lyrics, parts.karaoke, parts.pitch).pitchAnalysis,
        song.pitchAnalysis,
    );
});
