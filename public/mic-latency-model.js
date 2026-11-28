// SPDX-License-Identifier: GPL-3.0-only
// Sound detection is independent of pitch recognition. Keep capture open for reactivation.
export function recordMicActivity(mic, rms, time, gate = 0.015) {
    if (Number.isFinite(rms) && rms >= gate) {
        mic.lastSound = time;
        mic.hadSound = true;
    }
}
export function activeMicrophones(mics, time, completed = false) {
    const active = mics.filter((m) => m.hadSound);
    return active.length ? active : mics.slice(0, 1);
}
export function latencyEstimate(samples) {
    const values = samples
        .filter((x) => Number.isFinite(x) && x >= 0 && x <= 1500)
        .sort((a, b) => a - b);
    if (values.length < 3) return null;
    const median = values[Math.floor(values.length / 2)],
        clean = values.filter((x) => Math.abs(x - median) <= 180);
    if (clean.length < 3) return null;
    return Math.round(clean.reduce((a, b) => a + b, 0) / clean.length / 10) * 10;
}
// Each cue requires quiet beforehand; sustained sound cannot complete successive trials.
export class VoiceLatencyTrial {
    constructor(cueTime, gate = 0.015) {
        this.cueTime = cueTime;
        this.gate = gate;
        this.quiet = false;
        this.result = null;
        this.done = false;
    }
    frame(time, rms) {
        if (this.done) return this.result;
        if (rms < this.gate) {
            this.quiet = true;
            return null;
        }
        if (time < this.cueTime) {
            this.quiet = false;
            return null;
        }
        if (this.quiet && time <= this.cueTime + 1.5) {
            this.result = (time - this.cueTime) * 1000;
            this.done = true;
        }
        return this.result;
    }
}
