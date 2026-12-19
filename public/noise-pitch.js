// SPDX-License-Identifier: GPL-3.0-only
import { pitch } from './engine.js';

function highPass(samples, rate, cutoff) {
    const filtered = new Float32Array(samples.length);
    const keep = Math.exp((-2 * Math.PI * cutoff) / rate);
    let previousInput = 0,
        first = 0,
        previousFirst = 0,
        second = 0;
    for (let i = 0; i < samples.length; i++) {
        first = keep * (first + samples[i] - previousInput);
        previousInput = samples[i];
        second = keep * (second + first - previousFirst);
        previousFirst = first;
        filtered[i] = second;
    }
    return filtered;
}

function periodSupport(samples, rate, frequency, center = 0.5) {
    const lag = rate / frequency;
    const width = Math.min(0.75 * samples.length, Math.max(0.03 * rate, 2.8 * lag));
    const start = Math.max(0, Math.round(center * samples.length - width / 2));
    const end = Math.min(samples.length, Math.round(center * samples.length + width / 2));
    const step = Math.max(1, Math.floor(rate / 16000));
    let sumA = 0,
        sumB = 0,
        aa = 0,
        bb = 0,
        ab = 0,
        count = 0;
    for (let i = start + Math.ceil(lag); i < end; i += step) {
        const offset = i - lag,
            j = Math.floor(offset);
        const a = samples[i];
        const b = samples[j] + (samples[j + 1] - samples[j]) * (offset - j);
        sumA += a;
        sumB += b;
        aa += a * a;
        bb += b * b;
        ab += a * b;
        count++;
    }
    if (count < 32) return 0;
    const norm = Math.sqrt(
        Math.max(0, (aa - (sumA * sumA) / count) * (bb - (sumB * sumB) / count)),
    );
    return norm > 1e-12 ? (ab - (sumA * sumB) / count) / norm : 0;
}

function spansCenter(samples, rate, hz, center, side) {
    return (
        periodSupport(samples, rate, hz) >= center &&
        (periodSupport(samples, rate, hz, 0.33) >= side ||
            periodSupport(samples, rate, hz, 0.67) >= side)
    );
}

export function checkNoisePitch(candidate, samples, rate, gate, recoverQuiet = false) {
    if (candidate.midi !== null && candidate.confidence >= 0.92) return candidate;
    if (!recoverQuiet && candidate.midi === null) return candidate;
    if (candidate.rms < (recoverQuiet ? 0.0025 : gate)) return candidate;
    const lower = highPass(samples, rate, 150);
    const upper = highPass(samples, rate, 255);
    if (
        candidate.midi !== null &&
        spansCenter(samples, rate, candidate.hz, 0.7, 0.78) &&
        periodSupport(lower, rate, candidate.hz) >= 0.66 &&
        periodSupport(upper, rate, candidate.hz) >= 0.66
    )
        return candidate;

    // Recover a masked voice only when two filters find the same independent
    // frequency without a guide note. Alternate candidates still face the tracker.
    if (recoverQuiet) {
        const low = pitch(lower, rate, 0.0012);
        if (
            low.midi !== null &&
            low.confidence >= 0.9 &&
            spansCenter(lower, rate, low.hz, 0.75, 0.84)
        ) {
            const high = pitch(upper, rate, 0.0012);
            if (
                high.midi !== null &&
                high.confidence >= 0.92 &&
                Math.abs(low.midi - high.midi) <= 0.52
            )
                return {
                    ...low,
                    rms: candidate.rms,
                    quietRetry: candidate.quietRetry || candidate.rms < gate,
                    noiseRecovered: true,
                };
        }
    }
    if (candidate.midi === null) return candidate;
    return { ...candidate, midi: null, hz: null, confidence: 0, noiseRejected: true };
}
