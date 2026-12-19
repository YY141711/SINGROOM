// SPDX-License-Identifier: GPL-3.0-only
import { SpectralTransform } from './spectral-transform.js';

export const LEAK_VERSION = 1;
export const LEAK_DELAY_SECONDS = 0.38;
export const LEAK_BLOCK = 512;
const base64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function encodeLeakPath(samples) {
    const peak = samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
    const scale = Math.max(peak / 32767, 1e-9);
    const values = new Uint8Array(samples.length * 2);
    const view = new DataView(values.buffer);
    for (let i = 0; i < samples.length; i++)
        view.setInt16(i * 2, Math.round(samples[i] / scale), true);
    let data = '';
    for (let i = 0; i < values.length; i += 3) {
        const bits = (values[i] << 16) | ((values[i + 1] || 0) << 8) | (values[i + 2] || 0);
        data +=
            base64[bits >>> 18] +
            base64[(bits >>> 12) & 63] +
            (i + 1 < values.length ? base64[(bits >>> 6) & 63] : '=') +
            (i + 2 < values.length ? base64[bits & 63] : '=');
    }
    return { scale, data };
}

function decodeLeakPath({ scale, data }, length) {
    const values = new Uint8Array(length * 2);
    for (let i = 0, p = 0; i < data.length; i += 4, p += 3) {
        const bits =
            (base64.indexOf(data[i]) << 18) |
            (base64.indexOf(data[i + 1]) << 12) |
            (Math.max(0, base64.indexOf(data[i + 2])) << 6) |
            Math.max(0, base64.indexOf(data[i + 3]));
        values[p] = bits >>> 16;
        values[p + 1] = bits >>> 8;
        values[p + 2] = bits;
    }
    const view = new DataView(values.buffer);
    return Float32Array.from({ length }, (_, i) => view.getInt16(2 * i, true) * scale);
}

export function playbackEnvironment(value) {
    return value === 'headphones' ? 'headphones' : 'speakers';
}

export function leakProfileKey(output, mic, sampleRate) {
    return JSON.stringify([
        output,
        mic.settings.deviceId,
        mic.stream.getAudioTracks()[0].label,
        sampleRate,
        mic.settings.echoCancellation === true,
        mic.settings.noiseSuppression === true,
    ]);
}

export async function leakOutputKey(context) {
    const list = (await navigator.mediaDevices.enumerateDevices()).filter(
        (d) => d.kind === 'audiooutput',
    );
    const id = context.sinkId || 'default';
    const output =
        list.find((d) => d.deviceId === id) ||
        (id === 'default' && list.length === 1 ? list[0] : null);
    return output?.deviceId && output.label
        ? [id, output.deviceId, output.groupId, output.label]
        : null;
}

export function validLeakProfile(profile) {
    const bytes = 2 * (Math.floor(profile?.rate * LEAK_DELAY_SECONDS) + 1);
    return (
        profile?.version === LEAK_VERSION &&
        Number.isFinite(profile.measuredAt) &&
        Number.isInteger(profile.rate) &&
        profile.rate >= 8000 &&
        profile.rate <= 192000 &&
        typeof profile.key === 'string' &&
        profile.key.length <= 1600 &&
        typeof profile.channel === 'number' &&
        Number.isInteger(profile.channel) &&
        profile.channel >= 0 &&
        profile.channel < 4 &&
        [profile.before, profile.after, profile.reduce].every(Number.isFinite) &&
        profile.reduce >= 3 &&
        Array.isArray(profile.paths) &&
        profile.paths.length === 2 &&
        profile.paths.every(
            (path) =>
                path &&
                Number.isFinite(path.scale) &&
                path.scale >= 1e-9 &&
                path.scale <= 8 / 32767 &&
                typeof path.data === 'string' &&
                path.data.length === 4 * Math.ceil(bytes / 3) &&
                /^[A-Za-z0-9+/]*={0,2}$/.test(path.data) &&
                (path.data.length * 3) / 4 -
                    (path.data.endsWith('==') ? 2 : path.data.endsWith('=') ? 1 : 0) ===
                    bytes,
        )
    );
}

// Uniform partitioned overlap-save convolution bounds audio callback work.
export class LeakFilter {
    constructor(paths, rate) {
        const fftSize = LEAK_BLOCK * 2,
            length = Math.floor(rate * LEAK_DELAY_SECONDS) + 1;
        const partitionCount = Math.ceil(length / LEAK_BLOCK);
        this.fft = new SpectralTransform(fftSize);
        const complex = () => ({ re: new Float64Array(fftSize), im: new Float64Array(fftSize) });
        this.channels = paths.map((path) => {
            const coefficients = decodeLeakPath(path, length);
            return {
                history: Array.from({ length: partitionCount }, complex),
                previous: new Float32Array(LEAK_BLOCK),
                impulse: Array.from({ length: partitionCount }, (_, i) => {
                    const spectrum = complex();
                    spectrum.re.set(coefficients.subarray(i * LEAK_BLOCK, (i + 1) * LEAK_BLOCK));
                    this.fft.run(spectrum.re, spectrum.im);
                    return spectrum;
                }),
            };
        });
        this.count = partitionCount;
        this.cursor = 0;
        this.strength = 0;
        this.output = complex();
        this.prediction = this.output.re.subarray(LEAK_BLOCK);
    }

    process(input, left, right, residual) {
        const output = this.output;
        output.re.fill(0);
        output.im.fill(0);
        for (let c = 0; c < 2; c++) {
            const channel = this.channels[c],
                reference = c === 0 ? left : right;
            const current = channel.history[this.cursor];
            current.re.set(channel.previous);
            channel.previous.fill(0);
            if (reference) channel.previous.set(reference);
            current.re.set(channel.previous, LEAK_BLOCK);
            current.im.fill(0);
            this.fft.run(current.re, current.im);
            for (let p = 0; p < this.count; p++) {
                const x = channel.history[(this.cursor + this.count - p) % this.count];
                const h = channel.impulse[p];
                for (let k = 0; k <= LEAK_BLOCK; k++) {
                    output.re[k] += x.re[k] * h.re[k] - x.im[k] * h.im[k];
                    output.im[k] += x.re[k] * h.im[k] + x.im[k] * h.re[k];
                }
            }
        }
        this.cursor = (this.cursor + 1) % this.count;
        for (let k = 1; k < LEAK_BLOCK; k++) {
            output.re[2 * LEAK_BLOCK - k] = output.re[k];
            output.im[2 * LEAK_BLOCK - k] = -output.im[k];
        }
        this.fft.run(output.re, output.im, true);
        const predicted = this.prediction;
        let value = 0;
        let signal = 0;
        let power = 0;
        let peak = 0;
        for (let i = 0; i < input.length; i++) {
            const echo = predicted[i];
            signal += input[i] ** 2;
            power += echo ** 2;
            value += input[i] * echo;
            peak = Math.max(peak, Math.abs(input[i]));
        }
        const aligned =
            peak < 0.98 &&
            power > input.length * 1e-10 &&
            value >= 0.7 * power &&
            value >= 0.24 * Math.sqrt(power * signal);
        // A mismatched reference is bypassed immediately on the scoring branch.
        const target = aligned ? Math.min(1, value / power) : 0;
        this.strength = aligned ? this.strength + (target - this.strength) * 0.7 : 0;
        for (let i = 0; i < input.length; i++)
            residual[i] = input[i] - this.strength * predicted[i];
        return this.strength > 0.05;
    }
}
