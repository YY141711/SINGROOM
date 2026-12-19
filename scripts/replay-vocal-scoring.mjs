// SPDX-License-Identifier: GPL-3.0-only
// Offline, single-microphone replay for benchmark-vocadito.py.
import fs from 'node:fs';
import { evaluate } from '../public/engine.js';
import { PitchTracker, analyzeMicrophone, noteAt } from '../public/microphone.js';
import { VoiceOnsets } from '../public/scoring-policy.js';
import { analyzeQuietPitch, analyzeCenteredPitch } from './quiet-pitch-prototype.mjs';

const [pcmPath, referencesPath, outputPath, mode, echoPath] = process.argv.slice(2);
const bytes = fs.readFileSync(pcmPath);
const pcm = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
const references = JSON.parse(fs.readFileSync(referencesPath, 'utf8'));
const rate = 48000;
const size = 4096;
const hop = 1920;
const gate = 0.015;

function replay(notes, input = pcm, prototype = null, unscored = false, echo = null) {
    const mic = { tracker: new PitchTracker() };
    const activity = new VoiceOnsets();
    const frames = [];
    for (let end = size; end <= input.length; end += hop) {
        const samples = input.subarray(end - size, end);
        const t = (end - size / 2) / rate;
        const noteIndex = noteAt(notes, t);
        if (noteIndex < 0 && !unscored) {
            const rms = Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / size);
            activity.observe(t, rms, gate);
            mic.tracker.reset();
            continue;
        }
        const target = notes[noteIndex]?.midi ?? null;
        const measured = prototype
            ? prototype(mic, samples, rate, gate, target, echo?.subarray(end - size, end))
            : analyzeMicrophone(mic, samples, rate, { gate }, target);
        activity.observe(t, measured.rms, gate);
        frames.push({ ...measured, t, target, noteIndex });
    }
    const result = unscored ? null : evaluate(frames, notes, 0, true, { onsets: activity.times });
    return { result, frames };
}

if (mode === '--noise-pitch-comparison') {
    const screened = (centered) => (m, x, rate, gate, target) =>
        analyzeMicrophone(m, x, rate, { gate, noiseSuppression: true }, target, centered);
    const original = {
        baseline: replay(references.A1),
        screened: replay(references.A1, pcm, screened(false)),
        centered: replay(references.A1, pcm, analyzeCenteredPitch),
        screenedCentered: replay(references.A1, pcm, screened(true)),
    };
    fs.writeFileSync(outputPath, JSON.stringify({ original }));
    process.exit(0);
}

if (mode === '--echo-pitch-comparison') {
    const raw = fs.readFileSync(echoPath);
    const echo = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
    if (echo.length !== pcm.length) throw Error('Echo and microphone lengths differ');
    const original = {
        centered: replay(references.A1, pcm, analyzeCenteredPitch),
        echoGuard: replay(references.A1, pcm, analyzeCenteredPitch, false, echo),
    };
    fs.writeFileSync(outputPath, JSON.stringify({ original }));
    process.exit(0);
}

if (mode === '--field-comparison') {
    const original = {
        baseline: replay([], pcm, null, true),
        centered: replay([], pcm, analyzeCenteredPitch, true),
    };
    fs.writeFileSync(outputPath, JSON.stringify({ original }));
    process.exit(0);
}

if (mode === '--quiet-comparison' || mode === '--acoustic-comparison') {
    const reduced = pcm.map((sample) => sample * 0.5);
    const silence = new Float32Array(rate * 10);
    const controls = [{ start: 0, end: 10, midi: 60 }];
    let seed = 741;
    const noise = silence.map(() => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return (seed / 2 ** 32 - 0.5) * 0.034;
    });
    const trials =
        mode === '--acoustic-comparison'
            ? { original: [references.A1, pcm] }
            : {
                  original: [references.A1, pcm],
                  halfGain: [references.A1, reduced],
                  silence: [controls, silence],
                  whiteNoise: [controls, noise],
              };
    const outputs = Object.fromEntries(
        Object.entries(trials).map(([key, [notes, input]]) => [
            key,
            {
                baseline: replay(notes, input),
                prototype: replay(notes, input, analyzeQuietPitch),
                centered: replay(notes, input, analyzeCenteredPitch),
            },
        ]),
    );
    fs.writeFileSync(outputPath, JSON.stringify(outputs));
    process.exit(0);
}

const outputs = Object.fromEntries(
    Object.entries(references).map(([name, notes]) => [name, replay(notes)]),
);
// Paired controls: preserve the recording, change exactly one input per trial.
outputs.halfGain = replay(
    references.A1,
    pcm.map((sample) => sample * 0.5),
);
outputs.lateReference = replay(
    references.A1.map((n) => ({
        ...n,
        start: n.start + 0.2,
        end: n.end + 0.2,
    })),
);
outputs.higherReference = replay(references.A1.map((n) => ({ ...n, midi: n.midi + 1 })));
fs.writeFileSync(outputPath, JSON.stringify(outputs));
