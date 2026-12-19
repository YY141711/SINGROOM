// SPDX-License-Identifier: GPL-3.0-only
import {
    LEAK_BLOCK,
    LEAK_DELAY_SECONDS,
    LeakFilter,
    encodeLeakPath,
} from './accompaniment-leak.js';
import { SpectralTransform } from './spectral-transform.js';

function estimateBackgroundSpectrum(samples) {
    const meanSquare = samples.reduce((sum, x) => sum + x * x, 0) / samples.length;
    if (meanSquare < 10 ** (-64 / 10)) return null;
    const size = 2 * LEAK_BLOCK;
    const taper = Float64Array.from({ length: size }, (_, i) => Math.sin((Math.PI * i) / size));
    const fft = new SpectralTransform(size);
    const re = new Float64Array(size),
        im = new Float64Array(size);
    const bins = Array.from({ length: LEAK_BLOCK + 1 }, () => []);
    for (let start = 0; start + size <= samples.length; start += LEAK_BLOCK) {
        for (let i = 0; i < size; i++) re[i] = samples[start + i] * taper[i];
        im.fill(0);
        fft.run(re, im);
        for (let k = 0; k <= LEAK_BLOCK; k++) bins[k].push(re[k] ** 2 + im[k] ** 2);
    }
    // Use a percentile so a click during the initial room recording does not set the floor.
    return bins.map((power) => {
        power.sort((a, b) => a - b);
        return power[Math.floor((power.length - 1) * 0.62)];
    });
}

export function calibrationSignal(rate, legacy = false) {
    const size = 2 ** Math.ceil(Math.log2(rate * 0.95));
    const repeats = legacy ? 1 : 3;
    const validation = 1 + 2 * repeats;
    const channels = [
        new Float32Array((validation + 1) * size),
        new Float32Array((validation + 1) * size),
    ];
    const training = channels.map((_, channel) =>
        Array.from({ length: repeats }, (_, round) => 1 + channel + 2 * round),
    );
    const count = Math.floor(size * 0.55);
    const fade = Math.round(rate * 0.02);
    let seed = 7103;
    for (const [channel, data] of channels.entries()) {
        for (const section of [...training[channel], validation]) {
            for (let i = 0; i < count; i++) {
                seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
                data[section * size + i] =
                    (seed / 2 ** 32 - 0.5) * 0.16 * Math.min(1, i / fade, (count - i - 1) / fade);
            }
        }
    }
    return { size, channels, training, validation };
}

function estimatePath(reference, mic, sections, stop, fft, background) {
    const size = fft.size;
    const x = new Float64Array(size),
        xi = new Float64Array(size);
    const y = new Float64Array(size),
        yi = new Float64Array(size);
    const cross = new Float64Array(size),
        crossImag = new Float64Array(size);
    const inputPower = new Float64Array(size);
    for (const section of sections) {
        const from = section * size,
            to = from + size;
        x.set(reference.subarray(from, to));
        y.set(mic.subarray(from, to));
        xi.fill(0);
        yi.fill(0);
        fft.run(x, xi);
        fft.run(y, yi);
        for (let k = 0; k < size; k++) {
            inputPower[k] += x[k] ** 2 + xi[k] ** 2;
            cross[k] += y[k] * x[k] + yi[k] * xi[k];
            crossImag[k] += yi[k] * x[k] - y[k] * xi[k];
        }
    }
    const peak = inputPower.reduce((max, power) => Math.max(max, power), 0);
    for (let k = 0; k < size; k++) {
        const bin = Math.round((Math.min(k, size - k) * LEAK_BLOCK * 2) / size);
        const floor = background ? background[bin] * (size / LEAK_BLOCK) : 0;
        const power =
            inputPower[k] + peak * 0.00003 + Math.min(peak * 0.5, floor * sections.length * 0.6);
        cross[k] /= power;
        crossImag[k] /= power;
    }
    fft.run(cross, crossImag, true);
    if (background) {
        // The least repeatable low-energy coefficients are mostly calibration noise.
        const kernel = cross.subarray(0, stop + 1);
        const magnitudes = kernel.map(Math.abs).sort();
        const floor = magnitudes[Math.floor(magnitudes.length * 0.5)] * 2;
        for (let i = 0; i < kernel.length; i++) {
            const gain = kernel[i];
            const ratio = floor / Math.max(Math.abs(gain), 1e-12);
            kernel[i] = gain * Math.max(0, 1 - ratio ** 2);
        }
    }
    return encodeLeakPath(cross.subarray(0, stop + 1));
}

function level(samples) {
    return (
        10 *
        Math.log10(Math.max(1e-12, samples.reduce((sum, x) => sum + x ** 2, 0) / samples.length))
    );
}

export function measureLeak(rate, samples, legacy = false) {
    const { size, channels, training, validation } = calibrationSignal(rate, legacy);
    if (samples.length !== channels[0].length || samples.some((x) => !Number.isFinite(x)))
        throw Error('samples');
    const background = level(samples.subarray(0, size));
    const check = validation * size;
    const validationCapture = samples.subarray(check);
    const before = level(validationCapture);
    if (samples.some((x) => Math.abs(x) >= 0.98))
        return { status: 'clipping', before, after: before, reduce: 0 };
    if (before < background + 3 || before < -70)
        return { status: 'quiet', before, after: before, reduce: 0 };
    const ambient = legacy ? null : estimateBackgroundSpectrum(samples.subarray(0, size));
    const fft = new SpectralTransform(size);
    const paths = channels.map((data, i) =>
        estimatePath(
            data,
            samples,
            training[i],
            Math.floor(rate * LEAK_DELAY_SECONDS),
            fft,
            ambient,
        ),
    );
    const filter = new LeakFilter(paths, rate);
    const residual = new Float32Array(size);
    for (let i = 0; i < size; i += LEAK_BLOCK) {
        const start = check + i,
            end = start + LEAK_BLOCK;
        filter.process(
            validationCapture.subarray(i, i + LEAK_BLOCK),
            channels[0].subarray(start, end),
            channels[1].subarray(start, end),
            residual.subarray(i, i + LEAK_BLOCK),
        );
    }
    const after = level(residual),
        reduce = before - after;
    return {
        status: reduce >= 3 ? 'ready' : 'uncertain',
        before,
        after,
        reduce,
        paths,
        calibrationRevision: legacy ? 1 : 2,
    };
}
