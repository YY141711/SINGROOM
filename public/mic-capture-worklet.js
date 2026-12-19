// SPDX-License-Identifier: GPL-3.0-only
import { LEAK_BLOCK, LeakFilter, validLeakProfile } from './accompaniment-leak.js';

class MicCapture extends AudioWorkletProcessor {
    constructor({ processorOptions } = {}) {
        super();
        this.measuring = processorOptions?.leakMeasurement === true;
        this.ring = new Float32Array(4096);
        this.pos = this.filled = this.since = this.corrected = 0;
        this.port.onmessage = ({ data }) => {
            this.filter =
                validLeakProfile(data) && data.rate === sampleRate
                    ? new LeakFilter(data.paths, sampleRate)
                    : null;
            if (this.filter)
                this.block = Array.from({ length: 4 }, () => new Float32Array(LEAK_BLOCK));
            this.echoRing = this.filter ? new Float32Array(this.ring.length) : null;
            // A capture window should not straddle a change of correction policy.
            this.pos = this.filled = this.since = this.corrected = this.pending = 0;
        };
    }

    captureWindow(buffer) {
        const samples = new Float32Array(buffer.length);
        samples.set(buffer.subarray(this.pos));
        samples.set(buffer.subarray(0, this.pos), buffer.length - this.pos);
        return samples;
    }

    push(input, endFrame, prediction) {
        for (let i = 0; i < input.length; i++) {
            this.ring[this.pos] = input[i];
            if (this.echoRing) this.echoRing[this.pos] = prediction[i];
            this.pos = (this.pos + 1) % this.ring.length;
            this.filled++;
            this.since++;
        }
        if (this.filled >= 4096 && this.since >= sampleRate * 0.04) {
            this.since = 0;
            const samples = this.captureWindow(this.ring);
            const echoReference = this.echoRing ? this.captureWindow(this.echoRing) : null;
            this.port.postMessage(
                {
                    samples,
                    echoReference,
                    audioTime: endFrame / sampleRate,
                    leakCorrected: this.corrected > 0,
                },
                echoReference ? [samples.buffer, echoReference.buffer] : [samples.buffer],
            );
        }
        this.corrected = Math.max(0, this.corrected - input.length);
    }

    process(inputs, outputs) {
        for (const channel of outputs[0] || []) channel.fill(0);
        const input = inputs[0]?.[0];
        if (!input) return true;
        if (this.measuring) {
            for (let i = 0; i < input.length; i++) {
                this.ring[this.pos++] = input[i];
                if (this.pos === this.ring.length) {
                    const samples = this.ring;
                    this.port.postMessage(
                        { samples, firstFrame: currentFrame + i + 1 - samples.length },
                        [samples.buffer],
                    );
                    this.ring = new Float32Array(4096);
                    this.pos = 0;
                }
            }
        } else if (this.filter) {
            const [mic, left, right, residual] = this.block,
                reference = inputs[1];
            for (let i = 0; i < input.length; i++) {
                const j = this.pending++;
                mic[j] = input[i];
                left[j] = reference?.[0]?.[i] ?? 0;
                right[j] = (reference?.[1] ?? reference?.[0])?.[i] ?? 0;
                if (this.pending === LEAK_BLOCK) {
                    const corrected = this.filter.process(mic, left, right, residual);
                    const first = currentFrame + i + 1 - LEAK_BLOCK;
                    for (let offset = 0; offset < LEAK_BLOCK; offset += 128) {
                        if (corrected) this.corrected = 4096;
                        this.push(
                            residual.subarray(offset, offset + 128),
                            first + offset + 128,
                            this.filter.prediction.subarray(offset, offset + 128),
                        );
                    }
                    this.pending = 0;
                }
            }
        } else this.push(input, currentFrame + input.length);
        return true;
    }
}
registerProcessor('mic-capture', MicCapture);
