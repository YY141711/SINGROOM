// SPDX-License-Identifier: GPL-3.0-only
import { pitch } from '../public/engine.js';

import { centerRms, QUIET_FLOOR } from '../public/centered-pitch.js';

// Prototype only. Preserve the existing path for normal-level speech/song.
// A quiet window must support its own pitch without help from the reference.
export function analyzeQuietPitch(mic, samples, rate, gate, target) {
    const active = mic.tracker.last !== null && mic.tracker.misses < 2;
    const normalGate = active ? gate * 0.65 : gate;
    const measured = pitch(samples, rate, normalGate, target);
    if (
        measured.rms < normalGate &&
        measured.rms >= QUIET_FLOOR &&
        centerRms(samples, rate) >= Math.max(QUIET_FLOOR, measured.rms * 0.8)
    ) {
        const quiet = pitch(samples, rate, QUIET_FLOOR);
        if (quiet.midi !== null && quiet.confidence >= 0.9) {
            return { ...mic.tracker.update(quiet, target, gate * 0.65), quietRetry: true };
        }
    }
    return mic.tracker.update(measured, target, gate * 0.65);
}

export { analyzeCenteredPitch } from '../public/centered-pitch.js';
