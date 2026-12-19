// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { pitch, evaluate } from '../public/engine.js';
import { PitchTracker, analyzeMicrophone } from '../public/microphone.js';
const tone = (m, amp = 0.1) =>
    Float32Array.from(
        { length: 4096 },
        (_, i) => amp * Math.sin((2 * Math.PI * 440 * 2 ** ((m - 69) / 12) * i) / 48000),
    );
test('Reference cannot pull a pure voice into a subharmonic alias', () => {
    for (const m of [48, 60, 69, 72])
        for (const target of [m, m - 12, m - 7, m + 2])
            assert.ok(Math.abs(pitch(tone(m), 48000, 0.015, target).midi - m) < 0.05);
});
test('Quiet sustained voice uses hysteresis but silence never creates pitch', () => {
    const m = { tracker: new PitchTracker() };
    assert.ok(analyzeMicrophone(m, tone(60, 0.04), 48000, { gate: 0.015 }, 60).midi);
    assert.ok(analyzeMicrophone(m, tone(60, 0.018), 48000, { gate: 0.015 }, 60).midi);
    assert.equal(
        analyzeMicrophone(m, new Float32Array(4096), 48000, { gate: 0.015 }, 60).midi,
        null,
    );
});
test('Changed reference permits an octave-down real transition without a spurious missing frame', () => {
    const t = new PitchTracker();
    t.update({ midi: 48, rms: 0.1, confidence: 1 }, 60);
    assert.equal(t.update({ midi: 55, rms: 0.1, confidence: 1 }, 67).midi, 55);
});
const notes = [{ start: 0, end: 4, midi: 60 }],
    frames = Array.from({ length: 100 }, (_, i) => ({
        t: i * 0.04,
        midi: 60,
        target: 60,
        noteIndex: 0,
        rms: 0.1,
        confidence: 1,
    }));
test('Accurate and octave-down singing agree; wrong notes remain penalized', () => {
    const correct = evaluate(frames, notes),
        down = evaluate(
            frames.map((f) => ({ ...f, midi: 48 })),
            notes,
        ),
        wrong = evaluate(
            frames.map((f) => ({ ...f, midi: 63 })),
            notes,
        );
    assert.equal(correct.accuracy, 100);
    assert.equal(down.accuracy, 100);
    assert.ok(wrong.score < correct.score - 35);
    assert.ok(
        evaluate(
            frames.map((f) => ({ ...f, midi: 48 })),
            notes,
            0,
            false,
        ).accuracy < 1,
    );
});
test('Only bounded uncertain gaps receive grace; silence and long uncertainty count', () => {
    const brief = frames.map((f, i) => (i === 50 ? { ...f, midi: null, uncertain: true } : f));
    assert.equal(evaluate(brief, notes).coverage, 1);
    for (const uncertain of [true, false]) {
        const missing = frames.map((f, i) => (i > 19 ? { ...f, midi: null, uncertain } : f));
        assert.ok(evaluate(missing, notes).coverage < 0.21);
    }
});
test('Noise and rests cannot earn scores', () => {
    let seed = 1;
    const noise = Float32Array.from({ length: 4096 }, () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return (seed / 2 ** 32 - 0.5) * 0.2;
    });
    assert.equal(pitch(noise, 48000, 0.015, 60).midi, null);
    assert.equal(
        evaluate(
            frames.map((f) => ({ ...f, t: f.t + 10 })),
            notes,
        ).valid,
        false,
    );
});
test('Harmonic-rich voice with vibrato keeps its center without octave jumps', () => {
    const m = { tracker: new PitchTracker() },
        values = [];
    for (let frame = 0; frame < 50; frame++) {
        const t = frame * 0.04;
        const samples = Float32Array.from({ length: 4096 }, (_, i) => {
            const u = t + i / 48000,
                phase =
                    2 * Math.PI * 220 * u -
                    ((0.45 * 220 * Math.log(2)) / 12 / 6) * Math.cos(2 * Math.PI * 6 * u);
            return 0.06 * Math.sin(phase) + 0.08 * Math.sin(phase * 2) + 0.03 * Math.sin(phase * 3);
        });
        const p = analyzeMicrophone(m, samples, 48000, { gate: 0.015 }, 57);
        if (p.midi !== null) values.push(p.midi);
    }
    assert.ok(values.length >= 48);
    assert.ok(values.every((v) => Math.abs(v - 57) < 0.6));
});
