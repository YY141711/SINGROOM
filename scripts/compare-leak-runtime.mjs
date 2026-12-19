// SPDX-License-Identifier: GPL-3.0-only
import fs from 'node:fs';
import path from 'node:path';
import { calibrationSignal, measureLeak } from '../public/leak-calibration.js';
import { LEAK_BLOCK, LeakFilter } from '../public/accompaniment-leak.js';

const [mode, folder, ...names] = process.argv.slice(2);
const rate = 48000;
const write = (name, values) =>
    fs.writeFileSync(path.join(folder, name), Buffer.from(values.buffer));
const read = (name) => {
    const data = fs.readFileSync(path.join(folder, name));
    return new Float32Array(data.buffer, data.byteOffset, data.byteLength / 4);
};

if (mode === 'reference') {
    const [output, ...cases] = names;
    const profile = JSON.parse(fs.readFileSync(path.join(folder, 'calibration.json')));
    if (profile.status !== 'ready') throw Error('A calibrated reference is required');
    for (const name of cases) {
        const input = read(`${name}.f32`),
            left = read(`${name}-left.f32`),
            right = read(`${name}-right.f32`);
        const predicted = new Float32Array(input.length),
            residual = new Float32Array(LEAK_BLOCK);
        const filter = new LeakFilter(profile.paths, rate);
        for (let i = 0; i < input.length; i += LEAK_BLOCK) {
            const end = Math.min(input.length, i + LEAK_BLOCK);
            filter.process(
                input.subarray(i, end),
                left.subarray(i, end),
                right.subarray(i, end),
                residual,
            );
            predicted.set(filter.prediction.subarray(0, end - i), i);
        }
        fs.writeFileSync(path.join(output, `${name}-echo.f32`), Buffer.from(predicted.buffer));
    }
} else if (mode === 'probe') {
    for (const legacy of names.length ? [false, true] : [false]) {
        const { channels } = calibrationSignal(rate, legacy);
        channels.forEach((samples, i) =>
            write(`${legacy ? 'legacy-' : ''}probe-${i}.f32`, samples),
        );
    }
} else {
    const result = measureLeak(rate, read('calibration.f32'));
    fs.writeFileSync(path.join(folder, 'calibration.json'), JSON.stringify(result));
    if (mode !== 'external' && result.status !== 'ready')
        throw Error(`Held-out test: ${result.status} (${result.reduce} dB)`);
    const previous =
        mode === 'external' ? measureLeak(rate, read('legacy-calibration.f32'), true) : null;
    if (previous)
        fs.writeFileSync(path.join(folder, 'legacy-calibration.json'), JSON.stringify(previous));
    for (const name of names) {
        const input = read(`${name}.f32`);
        const left = read(`${name}-left.f32`),
            right = read(`${name}-right.f32`);
        for (const [suffix, profile] of previous
            ? [
                  ['previous', previous],
                  ['corrected', result],
              ]
            : [['corrected', result]]) {
            if (profile.status !== 'ready') {
                write(`${name}-${suffix}.f32`, input.slice());
                continue;
            }
            const residual = new Float32Array(input.length);
            const filter = new LeakFilter(profile.paths, rate);
            for (let i = 0; i < input.length; i += LEAK_BLOCK) {
                const end = i + LEAK_BLOCK;
                filter.process(
                    input.subarray(i, end),
                    left.subarray(i, end),
                    right.subarray(i, end),
                    residual.subarray(i, end),
                );
            }
            write(`${name}-${suffix}.f32`, residual);
        }
    }
}
