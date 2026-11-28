// SPDX-License-Identifier: GPL-3.0-only
class MicCapture extends AudioWorkletProcessor {
    constructor() {
        super();
        this.ring = new Float32Array(4096);
        this.pos = 0;
        this.filled = 0;
        this.since = 0;
    }
    process(inputs, outputs) {
        for (const channel of outputs[0] || []) channel.fill(0);
        const input = inputs[0]?.[0];
        if (!input) return true;
        for (let i = 0; i < input.length; i++) {
            this.ring[this.pos] = input[i];
            this.pos = (this.pos + 1) % this.ring.length;
            this.filled++;
            this.since++;
        }
        if (this.filled >= 4096 && this.since >= sampleRate * 0.04) {
            this.since = 0;
            const samples = new Float32Array(4096);
            for (let i = 0; i < 4096; i++) samples[i] = this.ring[(this.pos + i) % 4096];
            this.port.postMessage({ samples, audioTime: currentTime + input.length / sampleRate }, [
                samples.buffer,
            ]);
        }
        return true;
    }
}
registerProcessor('mic-capture', MicCapture);
