// SPDX-License-Identifier: GPL-3.0-only
export class GuideAudio {
    constructor(ctx, output = ctx.destination) {
        this.ctx = ctx;
        this.osc = ctx.createOscillator();
        this.osc.type = 'triangle';
        this.gain = ctx.createGain();
        this.gain.gain.value = 0;
        this.osc.connect(this.gain).connect(output);
        this.osc.start();
        this.last = null;
    }
    update(notes, t, key, enabled, volume = 0.055) {
        const n = enabled ? notes.find((n) => n.start <= t && n.end > t) : null;
        const midi = n ? n.midi + key : null;
        if (midi !== this.last || volume !== this.lastVolume) {
            const now = this.ctx.currentTime;
            this.gain.gain.cancelScheduledValues(now);
            this.gain.gain.setTargetAtTime(midi === null ? 0 : volume, now, 0.015);
            if (midi !== null)
                this.osc.frequency.setTargetAtTime(440 * 2 ** ((midi - 69) / 12), now, 0.01);
            this.last = midi;
            this.lastVolume = volume;
        }
    }
    stop() {
        this.update([], 0, 0, false);
    }
}
