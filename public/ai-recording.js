// SPDX-License-Identifier: GPL-3.0-only
// Actual filtered microphone PCM, placed on the existing song clock. Overlapping
// worklet windows overwrite each other; they must never be concatenated.
export class AiRecording {
    constructor(rate = 16000, limit = 600) {
        this.rate = rate;
        this.limit = limit;
        this.pcm = new Int16Array(0);
        this.length = 0;
        this.segments = [];
        this.exceeded = false;
    }
    add(samples, inputRate, center, tempo = 1, key = 0, audioTime, clock = this, latencyMs = 0) {
        // Adjacent overlapping windows share a sample clock. Re-reading the
        // media clock per callback can splice a different vowel phase at each hop.
        if (Number.isFinite(audioTime)) {
            const offset = center + (latencyMs * tempo) / 1000 - audioTime * tempo;
            const anchor = clock.anchor;
            if (
                !anchor ||
                anchor.tempo !== tempo ||
                anchor.key !== key ||
                Math.abs(offset - anchor.offset) > 0.025
            ) {
                clock.anchor = { offset, tempo, key };
            }
            center += clock.anchor.offset - offset;
        }
        const start = Math.max(0, center - (samples.length / (2 * inputRate)) * tempo);
        const end = center + (samples.length / (2 * inputRate)) * tempo;
        if (end <= 0 || this.exceeded) return;
        if (end > this.limit) {
            this.exceeded = true;
            this.pcm = new Int16Array(0);
            return;
        }
        const first = Math.ceil(start * this.rate),
            last = Math.ceil(end * this.rate);
        if (last > this.pcm.length) {
            const next = new Int16Array(
                Math.min(this.rate * this.limit, Math.max(last, this.pcm.length + this.rate * 30)),
            );
            next.set(this.pcm);
            this.pcm = next;
        }
        for (let i = first; i < last; i++) {
            const source = ((i / this.rate - center) / tempo) * inputRate + samples.length / 2;
            const j = Math.max(0, Math.min(samples.length - 1, Math.floor(source)));
            const fraction = Math.max(0, Math.min(1, source - j));
            const value =
                samples[j] * (1 - fraction) +
                samples[Math.min(j + 1, samples.length - 1)] * fraction;
            this.pcm[i] = Math.round(Math.max(-1, Math.min(1, value)) * 32767);
        }
        this.length = Math.max(last, this.length);
        const previous = this.segments.at(-1);
        if (
            previous &&
            previous.tempo === tempo &&
            previous.key === key &&
            start <= previous.end + 0.03
        ) {
            previous.end = end;
        } else {
            // Windows straddling a key/tempo change belong to the latest capture.
            while (this.segments.length && this.segments.at(-1).start >= start) this.segments.pop();
            if (this.segments.length)
                this.segments.at(-1).end = Math.min(start, this.segments.at(-1).end);
            this.segments.push({ start, end, tempo, key });
        }
    }
    truncate(time) {
        this.anchor = null;
        const position = Math.max(0, Math.round(time * this.rate));
        this.pcm.fill(0, position);
        this.length = Math.min(this.length, position);
        this.segments = this.segments
            .filter((s) => s.start < time)
            .map((s) => ({ ...s, end: Math.min(time, s.end) }));
    }
    async wav() {
        if (this.exceeded || !this.length) throw Error(this.exceeded ? 'duration' : 'audio');
        const buffer = new ArrayBuffer(44 + this.length * 2),
            view = new DataView(buffer);
        const text = (at, value) =>
            [...value].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
        text(0, 'RIFF');
        view.setUint32(4, buffer.byteLength - 8, true);
        text(8, 'WAVE');
        text(12, 'fmt ');
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true);
        view.setUint16(22, 1, true);
        view.setUint32(24, this.rate, true);
        view.setUint32(28, this.rate * 2, true);
        view.setUint16(32, 2, true);
        view.setUint16(34, 16, true);
        text(36, 'data');
        view.setUint32(40, this.length * 2, true);
        for (let i = 0; i < this.length; i++) {
            view.setInt16(44 + i * 2, this.pcm[i], true);
            if (i && i % 500000 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
        }
        this.pcm = new Int16Array(0);
        return new Blob([buffer], { type: 'audio/wav' });
    }
}
