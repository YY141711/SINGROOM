// SPDX-License-Identifier: GPL-3.0-only
class Shift extends AudioWorkletProcessor {
    static get parameterDescriptors() {
        return [
            {
                name: 'semitones',
                defaultValue: 0,
                minValue: -6,
                maxValue: 6,
                automationRate: 'k-rate',
            },
        ];
    }
    constructor() {
        super();
        this.buf = [new Float32Array(32768), new Float32Array(32768)];
        this.pos = 0;
        this.phase = 0;
    }
    process(inputs, outputs, params) {
        const input = inputs[0],
            out = outputs[0],
            ratio = 2 ** (params.semitones[0] / 12),
            window = sampleRate * 0.065;
        for (let i = 0; i < out[0].length; i++) {
            for (let c = 0; c < out.length; c++) {
                const x = input[c]?.[i] ?? input[0]?.[i] ?? 0,
                    b = this.buf[c % 2];
                b[this.pos] = x;
                if (Math.abs(ratio - 1) < 0.001) {
                    out[c][i] = x;
                    continue;
                }
                let sum = 0;
                for (let j = 0; j < 2; j++) {
                    const ph = (this.phase + j * 0.5) % 1,
                        delay = 128 + (ratio > 1 ? 1 - ph : ph) * window,
                        at = (this.pos - delay + 32768) % 32768,
                        lo = Math.floor(at),
                        sample = b[lo] * (1 - at + lo) + b[(lo + 1) % 32768] * (at - lo);
                    sum += sample * (0.5 - 0.5 * Math.cos(2 * Math.PI * ph));
                }
                out[c][i] = sum;
            }
            this.pos = (this.pos + 1) % 32768;
            this.phase = (this.phase + Math.abs(1 - ratio) / window) % 1;
        }
        return true;
    }
}
registerProcessor('key-shift', Shift);
