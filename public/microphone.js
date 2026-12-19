import { t as uiText } from './i18n.js';
// SPDX-License-Identifier: GPL-3.0-only
import { pitch, scoringPitch } from './engine.js';
import { scorableReference, VoiceOnsets } from './scoring-policy.js';
import { analyzeCenteredPitch } from './centered-pitch.js';
import { rejectAccompanimentPitch } from './accompaniment-pitch.js';
import { checkNoisePitch } from './noise-pitch.js';
const loaded = new WeakMap();
// Smooth only the display. Raw pitch remains available for vibrato and range analysis.
export class DisplayPitch {
    constructor() {
        this.reset();
    }
    reset() {
        this.value = null;
    }
    update(value) {
        if (!Number.isFinite(value)) {
            this.value = null;
            return null;
        }
        if (this.value === null || Math.abs(value - this.value) > 1.5) this.value = value;
        else if (Math.abs(value - this.value) > 0.15) this.value += (value - this.value) * 0.28;
        return this.value;
    }
}
function disconnectLink(source, ...connection) {
    try {
        source?.disconnect(...connection);
    } catch (error) {
        // A shared output can already have released this specific connection.
        if (error.name !== 'InvalidAccessError') throw error;
    }
}

export function echoGraph(ctx, input, settings) {
    let stopped = false;
    const dry = ctx.createGain(),
        delay = ctx.createDelay(1),
        feedback = ctx.createGain(),
        wet = ctx.createGain(),
        filter = ctx.createBiquadFilter();
    dry.gain.value = Number(settings.micVolume ?? (settings.echoEnabled ? 0.18 : 0));
    delay.delayTime.value = Math.max(0.08, Math.min(0.5, Number(settings.echoDelay) || 0.18));
    feedback.gain.value = 0.24;
    wet.gain.value = settings.echoEnabled
        ? Math.max(0, Math.min(0.5, Number(settings.echoLevel ?? 0.18)))
        : 0;
    filter.type = 'lowpass';
    filter.frequency.value = 3500;
    input.connect(dry).connect(ctx.destination);
    input.connect(delay).connect(filter).connect(wet).connect(ctx.destination);
    filter.connect(feedback).connect(delay);
    return {
        setLevels(mic, echo) {
            if (stopped) return;
            dry.gain.setTargetAtTime(Math.max(0, Math.min(1, mic)), ctx.currentTime, 0.02);
            wet.gain.setTargetAtTime(Math.max(0, Math.min(0.5, echo)), ctx.currentTime, 0.02);
        },
        stop() {
            if (stopped) return;
            stopped = true;
            disconnectLink(input, dry);
            disconnectLink(input, delay);
            for (const n of [dry, delay, feedback, wet, filter]) n.disconnect();
        },
    };
}
export class PitchTracker {
    constructor() {
        this.reset();
    }
    reset() {
        this.last = null;
        this.pending = null;
        this.misses = 0;
        this.recent = [];
        this.target = null;
    }
    update(p, target = null, gate = 0.015) {
        const voiced = p.rms >= gate,
            confidence = p.confidence ?? 1;
        if (p.midi === null || confidence < 0.75) {
            this.misses++;
            if (this.misses > 2) {
                this.last = null;
                this.recent = [];
                this.pending = null;
            }
            const bridge = this.misses <= 2 && voiced && confidence >= 0.5 && this.last !== null;
            return { ...p, midi: null, displayMidi: bridge ? this.last : null, uncertain: bridge };
        }
        this.misses = 0;
        const raw = p.midi;
        if (this.target !== target) {
            this.recent = [];
            this.pending = null;
            this.last = null;
            this.target = target;
        }
        if (
            this.last !== null &&
            Math.abs(raw - this.last) > 3 &&
            !(target !== null && Math.abs(raw - target) < 0.7)
        ) {
            if (this.pending === null || Math.abs(raw - this.pending) > 0.6) {
                this.pending = raw;
                return { ...p, midi: null, displayMidi: this.last, uncertain: true };
            }
            this.recent = [];
        }
        this.pending = null;
        this.recent.push(raw);
        if (this.recent.length > 3) this.recent.shift();
        const sorted = [...this.recent].sort((a, b) => a - b),
            value = sorted[Math.floor(sorted.length / 2)];
        this.last = value;
        return { ...p, midi: value, rawMidi: raw };
    }
}
export function noteAt(notes, t, minimumConfidence = 0.5) {
    let lo = 0,
        hi = notes.length - 1;
    while (lo <= hi) {
        const m = (lo + hi) >> 1;
        if (notes[m].start <= t) lo = m + 1;
        else hi = m - 1;
    }
    return hi >= 0 && t < notes[hi].end && scorableReference(notes[hi], minimumConfidence)
        ? hi
        : -1;
}
export function captureSongTime(
    songTime,
    audioNow,
    audioTime,
    windowSize,
    rate,
    manualMs = 0,
    outputDelay = 0,
    tempo = 1,
) {
    return (
        songTime -
        (Math.max(0, audioNow - audioTime) +
            windowSize / (2 * rate) +
            manualMs / 1000 +
            outputDelay) *
            tempo
    );
}
export async function openMicrophone(ctx, id, settings, index, onFrame, leak = {}) {
    if (!loaded.has(ctx)) loaded.set(ctx, ctx.audioWorklet.addModule('mic-capture-worklet.js'));
    await loaded.get(ctx);
    let expired = false,
        timer;
    const request = navigator.mediaDevices.getUserMedia({
        audio: {
            deviceId: id ? { exact: id } : undefined,
            echoCancellation: settings.echoCancellation === true,
            noiseSuppression: settings.noiseSuppression === true,
            autoGainControl: false,
        },
    });
    request.then(
        (s) => {
            if (expired) s.getTracks().forEach((t) => t.stop());
        },
        () => {},
    );
    const stream = await Promise.race([
        request,
        new Promise((_, reject) => {
            timer = setTimeout(() => {
                expired = true;
                reject(Error(uiText('microphone.208b49fdd002')));
            }, 15000);
        }),
    ]).finally(() => clearTimeout(timer));
    try {
        const input = ctx.createMediaStreamSource(stream),
            high = ctx.createBiquadFilter(),
            low = ctx.createBiquadFilter(),
            capture = new AudioWorkletNode(ctx, 'mic-capture', {
                numberOfInputs: leak.reference ? 2 : 1,
                processorOptions: { leakMeasurement: leak.measurement === true },
            });
        high.type = 'highpass';
        high.frequency.value = 35;
        high.Q.value = 0.707;
        low.type = 'lowpass';
        low.frequency.value = 4500;
        low.Q.value = 0.707;
        input.connect(high).connect(low).connect(capture).connect(ctx.destination);
        leak.reference?.connect(capture, 0, 1);
        capture.port.onmessage = ({ data }) => onFrame(data);
        const echo = echoGraph(ctx, input, settings);
        let stopped = false;
        return {
            index,
            stream,
            input,
            high,
            low,
            capture,
            echo,
            tracker: new PitchTracker(),
            display: new DisplayPitch(),
            frames: [],
            activity: new VoiceOnsets(),
            processing: { count: 0, totalMs: 0, maxMs: 0 },
            last: null,
            latency: Number(settings.micLatency?.[index] ?? settings.latency ?? 0),
            settings: stream.getAudioTracks()[0].getSettings(),
            stop() {
                if (stopped) return;
                stopped = true;
                capture.port.onmessage = null;
                try {
                    disconnectLink(leak.reference, capture, 0, 1);
                    echo.stop();
                } finally {
                    for (const node of [capture, low, high, input]) node.disconnect();
                    for (const track of stream.getTracks()) track.stop();
                }
            },
        };
    } catch (e) {
        stream.getTracks().forEach((t) => t.stop());
        throw e;
    }
}
export function analyzeMicrophone(
    m,
    samples,
    rate,
    settings,
    target = null,
    centered = settings.experimentalCenteredPitch === true,
    echoReference = null,
) {
    const started = performance.now();
    const gate = Number(settings.gate) || 0.015;
    const screenNoise = settings.noiseSuppression === true && !echoReference && !m.leakProfile;
    let result;
    if (centered) {
        result = analyzeCenteredPitch(m, samples, rate, gate, target, echoReference, screenNoise);
    } else {
        const active = m.tracker.last !== null && m.tracker.misses < 2;
        const raw = pitch(samples, rate, active ? gate * 0.65 : gate, target);
        result = m.tracker.update(
            screenNoise
                ? checkNoisePitch(raw, samples, rate, active ? gate * 0.65 : gate)
                : rejectAccompanimentPitch(raw, samples, echoReference, rate),
            target,
            gate * 0.65,
        );
    }
    if (m.processing) {
        const elapsed = performance.now() - started;
        m.processing.count++;
        m.processing.totalMs += elapsed;
        m.processing.maxMs = Math.max(elapsed, m.processing.maxMs);
    }
    if (screenNoise) result.noisePitchScreened = true;
    return result;
}
