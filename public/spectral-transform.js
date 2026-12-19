// SPDX-License-Identifier: GPL-3.0-only
export class SpectralTransform {
    constructor(size) {
        this.size = size;
        this.reverse = new Uint32Array(size);
        for (let i = 1, j = 0; i < size; i++) {
            let bit = size >> 1;
            for (; j & bit; bit >>= 1) j ^= bit;
            j ^= bit;
            this.reverse[i] = j;
        }
        this.cos = new Float64Array(size / 2);
        this.sin = new Float64Array(size / 2);
        for (let i = 0; i < size / 2; i++) {
            this.cos[i] = Math.cos((2 * Math.PI * i) / size);
            this.sin[i] = Math.sin((2 * Math.PI * i) / size);
        }
    }

    run(re, im, inverse = false) {
        const { size, reverse, cos, sin } = this;
        const direction = inverse ? 1 : -1;
        for (let i = 1; i < size; i++) {
            const j = reverse[i];
            if (i < j) {
                const real = re[i],
                    imaginary = im[i];
                re[i] = re[j];
                im[i] = im[j];
                re[j] = real;
                im[j] = imaginary;
            }
        }
        for (let width = 2; width <= size; width *= 2) {
            const half = width / 2,
                step = size / width;
            for (let base = 0; base < size; base += width) {
                for (let k = 0, p = 0; k < half; k++, p += step) {
                    const i = base + k,
                        j = i + half;
                    const wr = cos[p],
                        wi = direction * sin[p];
                    const r = re[j] * wr - im[j] * wi,
                        m = re[j] * wi + im[j] * wr;
                    re[j] = re[i] - r;
                    im[j] = im[i] - m;
                    re[i] += r;
                    im[i] += m;
                }
            }
        }
        if (inverse) for (let i = 0; i < size; i++) re[i] /= size;
    }
}
