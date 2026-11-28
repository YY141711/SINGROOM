// SPDX-License-Identifier: GPL-3.0-only
import { scoreAiFrames } from './ai-scoring-model.js';

// Model adapters must return measured frames in the existing song clock, never inferred scores.
// This boundary preserves the ordinary result on every AI failure and leaves model loading opt-in.
export async function additionalScoring({
    enabled,
    ordinary,
    reference,
    audio,
    infer,
    key = 0,
    octaves = true,
}) {
    if (!enabled) return { state: 'disabled', ordinary };
    if (!reference?.notes?.length) return { state: 'unavailable', ordinary, reason: 'reference' };
    if (typeof infer !== 'function' || !audio)
        return { state: 'unavailable', ordinary, reason: 'model-or-audio' };
    const started = performance.now();
    try {
        const measured = await infer(audio);
        if (
            !Array.isArray(measured.frames) ||
            measured.frames.some((frame) => !Number.isFinite(frame.t))
        ) {
            throw Error('Invalid AI frame clock');
        }
        const result = scoreAiFrames(
            measured.frames,
            reference.notes,
            reference.segments || [{ start: 0, end: audio.duration, tempo: 1, key }],
            octaves,
        );
        const elapsedSeconds = (performance.now() - started) / 1000;
        return {
            state: 'done',
            ordinary,
            additional: result,
            model: measured.model,
            elapsedSeconds,
            rtf: audio.duration > 0 ? elapsedSeconds / audio.duration : null,
        };
    } catch (error) {
        return { state: 'error', ordinary, error: error.message };
    }
}
