// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { pitch, evaluate } from '../public/engine.js';
import { analyzeMicrophone, noteAt, PitchTracker } from '../public/microphone.js';
import { scoringPolicy, pitchJudgement, VoiceOnsets } from '../public/scoring-policy.js';
import { mergeGeneratedMelody, markManualNotes } from '../public/melody-reference.js';
import { splitKaraoke, joinKaraoke } from '../public/karaoke-data.js';
import { scoreAiFrames, phraseBonus } from '../public/ai-scoring-model.js';

test('AI phrase credit requires a release and rest, is gain invariant and caps at 100', () => {
    const notes = [
        { start: 0, end: 1 },
        { start: 1.4, end: 2 },
    ];
    const segments = [{ start: 0, end: 2 }];
    const frames = Array.from({ length: 100 }, (_, i) => ({
        t: i / 50,
        midi: 60,
        confidence: 0.95,
        rms: i < 42 || i >= 70 ? 0.12 : i < 50 ? 0.05 : 0,
    }));
    const score = (input, base = 82) => phraseBonus(input, notes, segments, 0.015, base);
    const bonus = score(frames);
    assert.equal(bonus.applied, 1);
    assert.equal(bonus.evidence.length, 1);
    assert.equal(score(frames, 99.75).applied, 0.25);
    assert.equal(score(frames, 100).evidence.length, 0);
    assert.equal(score(frames.map((f) => ({ ...f, rms: f.rms * 0.5 }))).applied, 1);
    for (const rms of [0, 0.1]) {
        assert.equal(score(frames.map((f) => ({ ...f, rms }))).applied, 0);
    }
    assert.equal(score(frames.map((f) => ({ ...f, confidence: 0 }))).applied, 0);
});
import { AiRecording } from '../public/ai-recording.js';
import { scoringReportHTML } from '../public/scoring-report.js';

test('Phrase advice uses signed errors, and scoops reward a clean landing', () => {
    const run = (pitchAt) =>
        evaluate(
            Array.from({ length: 50 }, (_, i) => ({
                t: i / 50,
                midi: pitchAt(i),
                target: 60,
                rms: 0.1,
            })),
            [{ start: 0, end: 1, midi: 60 }],
        );
    const clean = run((i) => Math.min(60, 58 + i / 6));
    const rough = run((i) => (i === 0 ? 58 : 60.45));
    assert.equal(clean.scoops, rough.scoops);
    assert.ok(clean.events[0].quality > rough.events[0].quality);
    assert.equal(run(() => 59).phrases[0].guidance, 'low');
    assert.equal(rough.phrases[0].guidance, 'high');
    assert.equal(run((i) => (i < 20 ? 60 : null)).phrases[0].guidance, 'input');
    assert.match(scoringReportHTML(rough), /高め|sharp/);
    assert.match(scoringReportHTML(clean), /<meter/);
});

test('Phrase contrast rewards sustained changes at the same overall level distribution', () => {
    const notes = [0, 3, 6].map((start) => ({ start, end: start + 2, midi: 60 }));
    const run = (ordered, gain = 1) =>
        evaluate(
            notes.flatMap((n, j) =>
                Array.from({ length: 99 }, (_, i) => ({
                    t: n.start + i / 50,
                    midi: 60,
                    target: 60,
                    rms: [0.04, 0.08, 0.16][ordered ? j : i % 3] * gain,
                })),
            ),
            notes,
        );
    assert.ok(run(true).expression > run(false).expression);
    assert.equal(run(true).expression, run(true, 0.5).expression);
});

test('A centred vibrato sustains the note and an earlier transient cannot steal the onset', () => {
    const run = (offset) =>
        evaluate(
            Array.from({ length: 100 }, (_, i) => ({
                t: i / 50,
                midi: 60 + offset + 0.5 * Math.sin((i * Math.PI) / 5),
                target: 60,
                rms: 0.1,
            })),
            [{ start: 0, end: 2, midi: 60 }],
            0,
            true,
            { onsets: [-0.32, 0.02] },
        );
    assert.equal(run(0).rhythm, 100);
    assert.ok(run(0).longTone > 98);
    assert.ok(run(1).longTone < 75);
});

test('Low totals soften without flattening pitch differences or scoring silence', () => {
    const notes = [{ start: 0, end: 4, midi: 60 }];
    const run = (error, count = 200) =>
        evaluate(
            Array.from({ length: 200 }, (_, i) => ({
                t: i / 50,
                target: 60,
                midi: i < count ? 60 + error : null,
                rms: i < count ? 0.1 : 0,
            })),
            notes,
        );
    const good = run(0);
    assert.ok(good.score >= 80);
    assert.equal(good.score, good.diagnostics.rawScore);
    const near = run(1);
    const far = run(2);
    assert.ok(good.score > near.score && near.score > far.score);
    assert.ok(far.score > far.diagnostics.rawScore);
    assert.ok(run(0, 15).score < good.score);
    assert.equal(run(0, 0).valid, false);
});

test('AI latency correction follows consistent transitions without correcting wrong notes', () => {
    const notes = [60, 64, 62, 67, 64, 61, 65, 62, 69, 64, 60, 63, 67, 65].map((midi, i) => ({
        start: i * 0.5,
        end: (i + 1) * 0.5,
        midi,
    }));
    const segments = [{ start: 0, end: 7, key: 0, tempo: 1 }];
    const run = (shift, pitch, autoMicLatency = true, listening = null) => {
        const frames = notes.flatMap((note) =>
            Array.from({ length: 25 }, (_, i) => ({
                t: note.start + i * 0.02 + 0.005 + shift,
                midi: note.midi + pitch,
                rms: 0.1,
                confidence: 1,
            })),
        );
        return scoreAiFrames(frames, notes, segments, true, 0.015, { autoMicLatency, listening });
    };
    assert.equal(run(0, 0).diagnostics.alignmentOffsetMs, 0);
    const preview = run(0, 1, true, 5);
    assert.equal(preview.aiBonus.listening.applied, 0.5);
    assert.equal(preview.score, run(0, 1).score + 0.5);
    assert.equal(run(0, 1, true, NaN).score, run(0, 1).score);
    assert.equal(run(0.12, 0).diagnostics.alignmentOffsetMs, -120);
    assert.equal(run(0.12, 0, false).diagnostics.alignmentOffsetMs, 0);
    assert.ok(run(0.12, 0).score > run(0.12, 2).score + 30);
});

test('microphones share the transport origin while retaining calibrated input delay', () => {
    const clock = {};
    const inputs = [new AiRecording(), new AiRecording(), new AiRecording()];
    const samples = Float32Array.from({ length: 4096 }, (_, i) => Math.sin(i / 30));
    inputs[0].add(samples, 48000, 1, 1, 0, 8, clock);
    inputs[1].add(samples, 48000, 1.006, 1, 0, 8, clock);
    inputs[2].add(samples, 48000, 0.986, 1, 0, 8, clock, 20);
    assert.deepEqual(inputs[0].pcm, inputs[1].pcm);
    assert.equal(inputs[0].length - inputs[2].length, 320);
});

test('AI recording preserves overlapping PCM under media clock jitter and resets on seek', () => {
    const control = new AiRecording();
    const delayed = new AiRecording();
    for (let i = 0; i < 80; i++) {
        const samples = Float32Array.from(
            { length: 4096 },
            (_, j) => 0.1 * Math.sin((i * 1920 + j) * 0.028),
        );
        const time = 0.1 + i * 0.04;
        control.add(samples, 48000, time, 1, 0, time);
        delayed.add(samples, 48000, time + Math.sin(i) * 0.007, 1, 0, time);
    }
    assert.deepEqual(delayed.pcm, control.pcm);
    delayed.truncate(0);
    delayed.add(new Float32Array(4096), 48000, 0.2, 1, 0, 4);
    assert.equal(delayed.length, Math.ceil((0.2 + 2048 / 48000) * 16000));
});
import { calibrationSignal, measureLeak } from '../public/leak-calibration.js';
import {
    LEAK_BLOCK,
    LEAK_DELAY_SECONDS,
    LeakFilter,
    encodeLeakPath,
    validLeakProfile,
} from '../public/accompaniment-leak.js';
import { rejectAccompanimentPitch } from '../public/accompaniment-pitch.js';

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
test('Noise suppression without speaker correction rejects weak rumble and keeps a clear quiet bass voice', () => {
    const rate = 48000,
        settings = { noiseSuppression: true, experimentalCenteredPitch: true };
    let seed = 17;
    const wave = (i, frequency) => Math.sin((2 * Math.PI * frequency * i) / rate);
    const rumble = Float32Array.from({ length: 4096 }, (_, i) => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return 0.023 * wave(i, 55) + (1 + 0.21 * wave(i, 7)) * 0.026 * (seed / 2 ** 32 - 0.5);
    });
    const mic = () => ({ tracker: new PitchTracker() });
    const legacy = analyzeMicrophone(mic(), rumble, rate, { experimentalCenteredPitch: true });
    assert.notEqual(legacy.midi, null);
    const screened = analyzeMicrophone(mic(), rumble, rate, settings);
    assert.equal(screened.midi, null);
    assert.equal(screened.noiseRejected, true);
    const speaker = analyzeMicrophone({ ...mic(), leakProfile: {} }, rumble, rate, settings);
    assert.equal(speaker.midi, legacy.midi);
    assert.equal(speaker.noisePitchScreened, undefined);
    const quietBass = tone(110).map((value) => value * 0.036);
    const quiet = analyzeMicrophone(mic(), quietBass, rate, settings);
    assert.ok(Math.abs(quiet.midi - 45) < 0.2);
    assert.equal(quiet.quietRetry, true);
    const normal = analyzeMicrophone(mic(), quietBass, rate, { noiseSuppression: true });
    assert.equal(normal.midi, null);
});
test('Only aligned accompaniment evidence rejects a pitch, including a bass octave', () => {
    const frequency = 55,
        rate = 48000;
    const echo = tone(frequency);
    const slightlyRotated = Float32Array.from(
        echo,
        (_, i) => 0.025 * Math.sin((2 * Math.PI * frequency * i) / rate + 0.5),
    );
    const candidate = { hz: frequency, midi: 33, confidence: 0.93, rms: 0.018 };
    assert.equal(rejectAccompanimentPitch(candidate, slightlyRotated, echo, rate).midi, null);
    assert.equal(rejectAccompanimentPitch(candidate, slightlyRotated, null, rate), candidate);
    assert.equal(rejectAccompanimentPitch(candidate, slightlyRotated, tone(233), rate), candidate);
    const quiet = Float32Array.from(echo, (_, i) => {
        const phase = (2 * Math.PI * frequency * i) / rate;
        return 0.003 * Math.sin(phase) + 0.008 * Math.sin(3 * phase) + 0.004 * Math.sin(4 * phase);
    });
    assert.equal(rejectAccompanimentPitch(candidate, quiet, echo, rate), candidate);
});

test('The capture worklet aligns the microphone and predicted echo and drops the echo when disabled', async () => {
    const rate = 16000,
        frameMessages = [];
    let Processor;
    const scope = {
        AudioWorkletProcessor: class {
            port = { postMessage: (data) => frameMessages.push(data) };
        },
        registerProcessor: (_, ctor) => {
            Processor = ctor;
        },
        sampleRate: rate,
        currentFrame: 0,
    };
    const globals = Object.fromEntries(
        Object.keys(scope).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]),
    );
    Object.assign(globalThis, scope);
    try {
        await import('../public/mic-capture-worklet.js');
        const worklet = new Processor();
        const delays = new Float32Array(Math.floor(rate * LEAK_DELAY_SECONDS) + 1);
        delays[53] = 0.25;
        const profile = {
            version: 1,
            key: 'test',
            rate,
            channel: 0,
            measuredAt: 1,
            before: -20,
            after: -35,
            reduce: 15,
            paths: [encodeLeakPath(delays), encodeLeakPath(new Float32Array(delays.length))],
        };
        const waveform = (i) => (i < 0 ? 0 : 0.18 * Math.sin((2 * Math.PI * 160 * i) / rate));
        worklet.port.onmessage({ data: profile });
        const advance = (limit) => {
            for (let at = globalThis.currentFrame; at < limit; at += 128) {
                globalThis.currentFrame = at;
                const left = Float32Array.from({ length: 128 }, (_, i) => waveform(at + i));
                const mic = Float32Array.from(
                    { length: 128 },
                    (_, i) => 0.65 * waveform(at + i - 53),
                );
                worklet.process([[mic], [left, new Float32Array(128)]], [[new Float32Array(128)]]);
            }
            globalThis.currentFrame = limit;
        };
        advance(8192);
        const captured = frameMessages.at(-1);
        assert.equal(captured.samples.length, captured.echoReference.length);
        const start = Math.round(captured.audioTime * rate) - captured.echoReference.length;
        for (const at of [0, 39, 501, 4095])
            assert.ok(
                Math.abs(captured.echoReference[at] - 0.25 * waveform(start + at - 53)) < 1e-6,
            );
        const mic = { tracker: new PitchTracker() };
        assert.equal(
            analyzeMicrophone(mic, captured.samples, rate, {}, null, false, captured.echoReference)
                .echoRejected,
            true,
        );
        worklet.port.onmessage({ data: null });
        advance(12288);
        assert.equal(frameMessages.at(-1).echoReference, null);
    } finally {
        for (const [key, descriptor] of Object.entries(globals)) {
            if (descriptor) Object.defineProperty(globalThis, key, descriptor);
            else delete globalThis[key];
        }
    }
});
test('Leak calibration verifies a separate stereo test and bypasses a missing or mismatched reference', () => {
    const rate = 16000;
    const {
        channels: [left, right],
    } = calibrationSignal(rate);
    const mic = left.map((_, i) => (left[i - 211] ?? 0) * 0.63 + (right[i - 492] ?? 0) * 0.4);
    assert.equal(measureLeak(rate, new Float32Array(mic.length)).status, 'quiet');
    const measured = measureLeak(rate, mic);
    assert.equal(measured.status, 'ready');
    assert.ok(measured.reduce > 20);
    assert.ok(
        validLeakProfile({ ...measured, version: 1, rate, channel: 0, key: 'test', measuredAt: 1 }),
    );
    assert.equal(validLeakProfile({ ...measured, version: 1, rate: 44000 }), false);
    const quiet = Float32Array.from({ length: LEAK_BLOCK }, (_, i) => 0.004 * Math.sin(i * 0.078));
    const result = new Float32Array(LEAK_BLOCK);
    const filter = new LeakFilter(measured.paths, rate);
    assert.equal(filter.process(quiet, null, null, result), false);
    assert.deepEqual(result, quiet);
    const unrelated = new LeakFilter(measured.paths, rate);
    const active = left.findIndex((v) => Math.abs(v) > 0.01);
    for (let i = 0; i < 18; i++) {
        const start = active + i * LEAK_BLOCK;
        const reference = left.subarray(start, start + LEAK_BLOCK);
        assert.equal(unrelated.process(quiet, reference, reference, result), false);
    }
    assert.deepEqual(result, quiet);
});

test('Noise-aware calibration uses separate stereo passes and verifies its response on new audio', () => {
    const rate = 16000,
        {
            channels: [left, right],
            training,
            validation,
        } = calibrationSignal(rate);
    assert.deepEqual(training, [
        [1, 3, 5],
        [2, 4, 6],
    ]);
    assert.equal(validation, 7);
    const mic = left.map(
        (_, i) =>
            0.4 * (left[i - 390] ?? 0) + 0.25 * (right[i - 614] ?? 0) + 0.007 * Math.sin(i * 0.127),
    );
    const measured = measureLeak(rate, mic);
    assert.equal(measured.status, 'ready');
    assert.equal(measured.calibrationRevision, 2);
    assert.ok(measured.reduce > 8);
    assert.equal(measureLeak(rate, mic.fill(0.99)).status, 'clipping');
});
test('Experimental capture recovers quiet periodic voice without including silent centers', () => {
    const settings = { experimentalCenteredPitch: true };
    const mic = () => ({ tracker: new PitchTracker() });
    const quiet = tone(220).map((x) => x * 0.04);
    assert.equal(analyzeMicrophone(mic(), quiet, 48000, {}, 57).midi, null);
    const trial = mic();
    const detected = analyzeMicrophone(trial, quiet, 48000, settings, 57);
    assert.ok(Math.abs(detected.midi - 57) < 0.15);
    assert.equal(detected.quietRetry, true);
    const hollow = tone(220).fill(0, 1350, 2750);
    assert.equal(analyzeMicrophone(trial, hollow, 48000, settings, 57).midi, null);
    assert.equal(analyzeMicrophone(trial, new Float32Array(4096), 48000, settings, 57).midi, null);
    assert.equal(evaluate(frames, notes).scoringPipeline, 'reference-370');
    assert.equal(
        evaluate(frames, notes, 0, true, { centeredPitch: true }).scoringPipeline,
        'reference-370-centered-2',
    );
});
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
