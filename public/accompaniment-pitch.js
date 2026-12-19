// SPDX-License-Identifier: GPL-3.0-only

function echoPeriodicity(reference, lag, step) {
    let a = 0,
        b = 0,
        aa = 0,
        bb = 0,
        ab = 0,
        count = 0;
    for (let i = Math.ceil(lag); i < reference.length; i += step) {
        const offset = i - lag,
            index = Math.floor(offset);
        const x = reference[i];
        const y = reference[index] + (reference[index + 1] - reference[index]) * (offset - index);
        a += x;
        b += y;
        aa += x * x;
        bb += y * y;
        ab += x * y;
        count++;
    }
    const norm = Math.sqrt(Math.max(0, (aa - (a * a) / count) * (bb - (b * b) / count)));
    return norm > 1e-12 ? (ab - (a * b) / count) / norm : 0;
}

// Estimate how much of the candidate's harmonic energy moves with the aligned
// accompaniment. Complex coherence allows the room response to rotate phase.
function coherentHarmonics(samples, reference, rate, hz, step) {
    let voicedEnergy = 0,
        echoEnergy = 0;
    const windowSize = Math.floor(samples.length / 4);
    for (
        let harmonic = 1;
        harmonic <= 6 && harmonic * hz < Math.min(5500, rate / (2 * step));
        harmonic++
    ) {
        const radians = (2 * Math.PI * harmonic * hz) / rate;
        const cosStep = Math.cos(radians * step),
            sinStep = Math.sin(radians * step);
        let signal = 0,
            echo = 0,
            crossReal = 0,
            crossImag = 0;
        for (let part = 0; part < 4; part++) {
            const start = part * windowSize;
            let a = 0,
                ai = 0,
                b = 0,
                bi = 0,
                c = 1,
                s = 0;
            for (let i = 0; i < windowSize; i += step) {
                const w = Math.sin((Math.PI * i) / windowSize) ** 2;
                const x = samples[start + i] * w,
                    y = reference[start + i] * w;
                a += x * c;
                ai += x * s;
                b += y * c;
                bi += y * s;
                const next = c * cosStep - s * sinStep;
                s = s * cosStep + c * sinStep;
                c = next;
            }
            signal += a * a + ai * ai;
            echo += b * b + bi * bi;
            crossReal += a * b + ai * bi;
            crossImag += ai * b - a * bi;
        }
        voicedEnergy += signal;
        if (echo >= 0.02 * signal && echo > 1e-12)
            echoEnergy += Math.min(signal, (crossReal * crossReal + crossImag * crossImag) / echo);
    }
    return voicedEnergy > 1e-12 ? echoEnergy / voicedEnergy : 0;
}

export function rejectAccompanimentPitch(candidate, samples, reference, rate) {
    if (
        !reference ||
        reference.length !== samples.length ||
        candidate.midi === null ||
        !(candidate.hz > 0)
    )
        return candidate;
    const step = Math.max(1, Math.floor(rate / 16000));
    const lag = rate / candidate.hz;
    if (lag >= reference.length / 2 || echoPeriodicity(reference, lag, step) < 0.72)
        return candidate;
    if (coherentHarmonics(samples, reference, rate, candidate.hz, step) < 0.8) return candidate;
    return { ...candidate, midi: null, hz: null, confidence: 0, echoRejected: true };
}
