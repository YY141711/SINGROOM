// SPDX-License-Identifier: GPL-3.0-only
import { evaluate } from './engine.js';
import { scoringPolicy, scorableReference, VoiceOnsets } from './scoring-policy.js';

// Bake each captured key into the reference, and undo pitch changes caused by
// recording on the song clock at non-unit tempo. No reference pitch is invented.
export function scoreAiFrames(frames, notes, segments, octaves = true, gate = 0.015, options = {}) {
    const policy = scoringPolicy(options.policy),
        activity = new VoiceOnsets();
    const reference = segments
        .flatMap((segment) =>
            notes
                .filter(
                    (n) =>
                        scorableReference(n, policy.referenceConfidence) &&
                        n.end > segment.start &&
                        n.start < segment.end,
                )
                .map((n) => ({
                    ...n,
                    start: Math.max(n.start, segment.start),
                    end: Math.min(n.end, segment.end),
                    midi: n.midi + segment.key,
                })),
        )
        .sort((a, b) => a.start - b.start);
    let ni = 0,
        si = 0,
        previous = -Infinity;
    const measured = [];
    for (const frame of frames) {
        if (
            !Number.isFinite(frame.t) ||
            frame.t <= previous ||
            !Number.isFinite(frame.rms) ||
            frame.rms < 0 ||
            !Number.isFinite(frame.confidence) ||
            frame.confidence < 0 ||
            frame.confidence > 1 ||
            (frame.midi !== null && !Number.isFinite(frame.midi))
        )
            throw Error('Invalid AI output');
        previous = frame.t;
        activity.observe(frame.t, frame.rms, gate);
        while (si < segments.length && segments[si].end <= frame.t) si++;
        while (ni < reference.length && reference[ni].end <= frame.t) ni++;
        const segment = segments[si],
            note = reference[ni];
        if (!segment || !note || frame.t < segment.start || frame.t < note.start) continue;
        const raw = frame.midi === null ? null : frame.midi + 12 * Math.log2(segment.tempo);
        measured.push({
            ...frame,
            midi: frame.rms >= gate ? raw : null,
            rawMidi: raw,
            confidence: frame.rms >= gate ? frame.confidence : 0,
            target: note.midi,
            noteIndex: ni,
        });
    }
    const result = evaluate(measured, reference, 0, octaves, { policy, onsets: activity.times });
    result.diagnostics ||= {};
    result.diagnostics.excludedReferenceNotes = notes.filter(
        (n) => !scorableReference(n, policy.referenceConfidence),
    ).length;
    return result;
}
