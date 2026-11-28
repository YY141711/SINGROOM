// SPDX-License-Identifier: GPL-3.0-only
import fs from 'node:fs';
import os from 'node:os';
import { pathToFileURL, fileURLToPath } from 'node:url';
const modulePath =
    process.argv[2] || fileURLToPath(new URL('../public/engine.js', import.meta.url));
const { pitch, evaluate } = await import(pathToFileURL(modulePath));
let seed = 27;
const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32 - 0.5;
};
const cases = [
    ['low-45Hz', 45, 0],
    ['low-55Hz', 55, 0],
    ['mid-110Hz', 110, 0],
    ['mid-220Hz', 220, 0],
    ['mid-440Hz', 440, 0],
    ['high-1400Hz', 1400, 0],
    ['high-1800Hz', 1800, 0],
    ['high-2200Hz', 2200, 0],
    ['high-2800Hz', 2800, 0],
    ['high-3500Hz', 3500, 0],
    ['high-4000Hz', 4000, 0],
    ['noise-220Hz', 220, 0.03],
    ['quiet-440Hz', 440, 0.005],
    ['silence', 0, 0],
    ['noise-only', 0, 0.2],
    ['chorus', 440, 0, 523.25],
];
const traces = [],
    times = [];
for (const [name, hz, noise, chorus] of cases) {
    const errors = [],
        detected = [],
        amplitude = name.startsWith('quiet') ? 0.03 : 0.15;
    for (let frame = 0; frame < 30; frame++) {
        const a = Float32Array.from(
            { length: 4096 },
            (_, i) =>
                (hz ? amplitude * Math.sin((2 * Math.PI * hz * (i + frame * 1920)) / 48000) : 0) +
                noise * random() +
                (chorus ? 0.12 * Math.sin((2 * Math.PI * chorus * (i + frame * 1920)) / 48000) : 0),
        );
        const start = performance.now();
        const p = pitch(a, 48000, 0.015);
        times.push(performance.now() - start);
        detected.push(p.midi !== null);
        if (p.midi !== null && hz)
            errors.push(Math.abs(p.midi - (69 + 12 * Math.log2(hz / 440))) * 100);
    }
    traces.push({
        name,
        voiced: detected.filter(Boolean).length,
        frames: 30,
        meanCentError: errors.length ? errors.reduce((a, b) => a + b) / errors.length : null,
        rpa50: hz ? errors.filter((e) => e <= 50).length / 30 : null,
        rca50: hz
            ? errors.filter((e) => Math.abs(e - 1200 * Math.round(e / 1200)) <= 50).length / 30
            : null,
        octaveErrors:
            errors.filter((e) => e >= 1150 && Math.abs(e - 1200 * Math.round(e / 1200)) <= 50)
                .length / 30,
    });
}
const notes = [{ start: 0, end: 4, midi: 60 }],
    frames = Array.from({ length: 100 }, (_, i) => ({
        t: i * 0.04,
        midi: 60,
        target: 60,
        rms: 0.1,
        confidence: 0.99,
        noteIndex: 0,
    }));
const variations = {
    correct: frames,
    semitone: frames.map((f) => ({ ...f, midi: 61 })),
    octave: frames.map((f) => ({ ...f, midi: 48 })),
    delayed: frames.map((f) => ({ ...f, midi: f.t < 0.3 ? null : 60 })),
    vibrato: frames.map((f) => ({ ...f, midi: 60 + 0.55 * Math.sin(2 * Math.PI * 5 * f.t) })),
    unstable: frames.map((f) => ({ ...f, midi: 60 + (f.t % 0.48 < 0.24 ? 0.7 : -0.7) })),
    silence: frames.map((f) => ({ ...f, midi: null, rms: 0 })),
};
const scores = Object.fromEntries(
    Object.entries(variations).map(([name, f]) => {
        const r = evaluate(f, notes);
        return [
            name,
            {
                score: r.score,
                accuracy: r.accuracy,
                stability: r.stability,
                rhythm: r.rhythm,
                valid: r.valid,
            },
        ];
    }),
);
times.sort((a, b) => a - b);
const report = {
    source: modulePath,
    cpu: os.cpus()[0].model,
    ramGiB: os.totalmem() / 1024 ** 3,
    cases: traces,
    scores,
    frameMilliseconds: {
        median: times[Math.floor(times.length * 0.5)],
        p95: times[Math.floor(times.length * 0.95)],
        max: times.at(-1),
    },
    rssMiB: process.memoryUsage().rss / 1024 ** 2,
};
const output = process.argv[3] || 'benchmark-scoring.json';
fs.writeFileSync(output, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
