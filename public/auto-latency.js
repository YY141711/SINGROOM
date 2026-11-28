// SPDX-License-Identifier: GPL-3.0-only
import { noteAt } from './microphone.js';
// Infer timing alignment, not physical hardware latency. Never rewrite recorded frames.
export class AutoMicLatency {
    constructor(initial = 100) {
        this.initial = initial;
        this.value = initial;
        this.samples = [];
        this.lastCheck = -Infinity;
    }
    update(t, p, notes, key = 0, tempo = 1, octaves = true) {
        if (!Number.isFinite(t) || !Number.isFinite(p.midi) || p.confidence < 0.85)
            return this.value;
        if (this.samples.length && t <= this.samples.at(-1).t) {
            this.samples = [];
            this.lastCheck = t;
        }
        if (this.samples.length && t - this.samples.at(-1).t < 0.07) return this.value;
        this.samples.push({ t, midi: p.midi });
        this.samples = this.samples.filter((s) => s.t >= t - 8);
        if (t - this.lastCheck < 4 || this.samples.length < 65) return this.value;
        this.lastCheck = t;
        let changes = 0;
        for (let i = 1; i < this.samples.length; i++)
            if (Math.abs(this.samples[i].midi - this.samples[i - 1].midi) > 0.75) changes++;
        if (changes < 4) return this.value;
        const scores = [];
        for (
            let ms = Math.max(-500, this.initial - 150);
            ms <= Math.min(2000, this.initial + 150);
            ms += 10
        ) {
            let error = 0,
                count = 0;
            const targets = new Set();
            for (const s of this.samples) {
                const i = noteAt(notes, s.t - (ms / 1000) * tempo);
                if (i < 0) continue;
                let d = Math.abs(s.midi - (notes[i].midi + key));
                if (octaves) d = Math.abs(((d + 6) % 12) - 6);
                error += Math.min(3, d);
                count++;
                targets.add(notes[i].midi);
            }
            if (count >= this.samples.length * 0.8 && targets.size >= 3)
                scores.push({ ms, error: error / count });
        }
        if (scores.length < 8) return this.value;
        scores.sort((a, b) => a.error - b.error);
        const best = scores[0],
            far = scores.filter((s) => Math.abs(s.ms - best.ms) >= 60);
        const current = scores.reduce((a, b) =>
            Math.abs(a.ms - this.value) < Math.abs(b.ms - this.value) ? a : b,
        );
        if (
            best.error > 0.45 ||
            !far.length ||
            Math.min(...far.map((s) => s.error)) - best.error < 0.12 ||
            current.error - best.error < 0.06
        )
            return this.value;
        this.value += Math.max(-10, Math.min(10, best.ms - this.value));
        return this.value;
    }
}
