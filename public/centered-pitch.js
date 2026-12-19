// SPDX-License-Identifier: GPL-3.0-only
import { pitch } from './engine.js';
import { rejectAccompanimentPitch } from './accompaniment-pitch.js';
import { checkNoisePitch } from './noise-pitch.js';

export const QUIET_FLOOR = 0.0025;

export function centerRms(samples, rate) {
    const radius = Math.min(samples.length >> 1, Math.round(rate * 0.012));
    if (radius === 0) return 0;
    const start = (samples.length >> 1) - radius;
    let energy = 0;
    for (let i = start; i < start + 2 * radius; i++) energy += samples[i] ** 2;
    return Math.sqrt(energy / (2 * radius));
}

export function analyzeCenteredPitch(
    mic,
    samples,
    rate,
    gate,
    target,
    echoReference = null,
    screenNoise = false,
) {
    const active = mic.tracker.last !== null && mic.tracker.misses < 2;
    const normalGate = active ? gate * 0.65 : gate;
    const track = (candidate) => {
        const checked = screenNoise
            ? checkNoisePitch(candidate, samples, rate, normalGate, true)
            : rejectAccompanimentPitch(candidate, samples, echoReference, rate);
        return mic.tracker.update(checked, target, gate * 0.65);
    };
    const measured = pitch(samples, rate, normalGate, target);
    const middle = centerRms(samples, rate);
    const quiet = measured.rms < normalGate;
    if (!quiet && (measured.midi === null || middle >= measured.rms * 0.7)) {
        return track(measured);
    }
    if (middle >= QUIET_FLOOR && middle >= measured.rms * (quiet ? 0.78 : 0.56)) {
        const candidate = quiet ? pitch(samples, rate, QUIET_FLOOR) : measured;
        if (candidate.midi !== null && candidate.confidence >= (quiet ? 0.88 : 0.75)) {
            const radius = Math.min(
                samples.length >> 1,
                Math.round(rate * (candidate.hz < 110 ? 0.032 : 0.021)),
            );
            const center = samples.length >> 1;
            const local = pitch(
                samples.subarray(center - radius, center + radius),
                rate,
                QUIET_FLOOR,
            );
            if (
                local.midi !== null &&
                local.confidence >= 0.79 &&
                Math.abs(candidate.midi - local.midi) <= 0.85
            ) {
                return track({ ...candidate, quietRetry: quiet });
            }
        }
    }
    // Do not extend a neighboring vowel into a center that has no pitch evidence.
    return track({ ...measured, midi: null, hz: null, rms: middle, confidence: 0 });
}
