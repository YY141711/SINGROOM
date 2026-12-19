// SPDX-License-Identifier: GPL-3.0-only
import { evaluate } from './engine.js';
import { scoringPolicy, scorableReference, VoiceOnsets } from './scoring-policy.js';

// Compare the release of one phrase with the attack after a short rest.
// Absolute gain and the number of detected techniques do not award points.
export function phraseBonus(frames, notes, segments, gate, baseScore) {
    const evidence = [];
    let cursor = 0;
    let segment = 0;
    let opportunities = 0;
    for (let i = 1; i < notes.length; i++) {
        const left = notes[i - 1],
            right = notes[i];
        const gap = right.start - left.end;
        if (
            gap < 0.18 ||
            gap > 1.5 ||
            left.end - left.start < 0.32 ||
            right.end - right.start < 0.24
        )
            continue;
        const start = left.end - 0.3,
            end = right.start + 0.22;
        while (segments[segment]?.end <= start) segment++;
        const part = segments[segment];
        if (!part || part.start > start || part.end < end) continue;
        opportunities++;
        while (cursor < frames.length && frames[cursor].t < start) cursor++;
        const levels = [[], [], [], []];
        for (let j = cursor; j < frames.length && frames[j].t < end; j++) {
            const f = frames[j];
            if (f.t >= left.end + 0.04 && f.t < right.start - 0.04) {
                levels[2].push(f.rms);
                continue;
            }
            if (f.midi === null || f.confidence < 0.6 || f.rms < gate) continue;
            if (f.t < left.end - 0.16) levels[0].push(f.rms);
            else if (f.t < left.end) levels[1].push(f.rms);
            else if (f.t >= right.start) levels[3].push(f.rms);
        }
        if (levels.some((values) => values.length < 4)) continue;
        const [body, release, rest, attack] = levels.map(
            (values) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)],
        );
        if (rest > release * 0.65 || release < body * 0.25) continue;
        const contrast = Math.min(body, attack) / release;
        if (contrast < 1.2) continue;
        evidence.push({ start, end, quality: Math.min(1, (contrast - 1) / 0.8) });
    }
    const base = Math.round(baseScore * 100);
    const earned = evidence.reduce((sum, item) => sum + item.quality, 0);
    const applied = Math.min(10000 - base, Math.round((300 * earned) / Math.max(3, opportunities)));
    return {
        version: 1,
        base: base / 100,
        applied: applied / 100,
        opportunities,
        evidence: applied ? evidence : [],
    };
}

// Bake each captured key into the reference, and undo pitch changes caused by
// recording on the song clock at non-unit tempo. No reference pitch is invented.
export function estimateTimingOffset(frames, notes, gate) {
    // Align changes in pitch, independent of the singer's absolute key.
    // Require the same timing evidence in both halves of the performance.
    const motion = [];
    for (let i = 5; i < frames.length; i++) {
        const a = frames[i - 5],
            b = frames[i];
        if (
            a.midi === null ||
            b.midi === null ||
            a.rms < gate ||
            b.rms < gate ||
            Math.min(a.confidence, b.confidence) < 0.75 ||
            b.t - a.t > 0.12
        )
            continue;
        const delta = b.midi - a.midi;
        if (Math.abs(delta) >= 0.85 && Math.abs(delta) <= 9)
            motion.push({ start: a.t, end: b.t, delta });
    }
    if (motion.length < 24) return 0;
    function estimate(rows) {
        let best = 0,
            peak = 0,
            baseline = 0;
        for (let ms = -180; ms <= 180; ms += 20) {
            let left = 0,
                right = 0,
                score = 0;
            const changes = new Set();
            for (const row of rows) {
                const start = row.start + ms / 1000,
                    end = row.end + ms / 1000;
                while (notes[left]?.end <= start) left++;
                while (notes[right]?.end <= end) right++;
                if (
                    !notes[right] ||
                    !notes[left] ||
                    notes[left].start > start ||
                    notes[right].start > end ||
                    left === right
                )
                    continue;
                const difference = notes[right].midi - notes[left].midi;
                if (difference * row.delta <= 0) continue;
                score += 1 / (1 + Math.abs(row.delta - difference));
                changes.add(right);
            }
            if (!ms) baseline = score;
            if (score > peak && changes.size >= 3) {
                peak = score;
                best = ms;
            }
        }
        return peak >= 3 && peak - baseline >= 1.5 ? best : 0;
    }
    const middle = Math.floor(motion.length / 2);
    const first = estimate(motion.slice(0, middle)),
        last = estimate(motion.slice(middle));
    if (first * last <= 0 || Math.abs(first - last) > 40) return 0;
    return (first + last) / 2000;
}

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
    const offset =
        options.autoMicLatency && segments.length === 1
            ? estimateTimingOffset(frames, reference, gate)
            : 0;
    if (offset) frames = frames.map((frame) => ({ ...frame, t: frame.t + offset }));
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
    if (result.valid && Number.isFinite(result.score)) {
        result.aiBonus = phraseBonus(frames, reference, segments, gate, result.score);
        const estimate = options.listening;
        if (
            Number.isFinite(estimate) &&
            estimate >= 1 &&
            estimate <= 5 &&
            result.coverage >= 0.5 &&
            result.diagnostics.measuredFrames >= 100
        ) {
            const bonus = result.aiBonus;
            const extra = Math.max(
                0,
                Math.min(
                    0.5,
                    (estimate - 2.832) * 0.5,
                    3 - bonus.applied,
                    100 - bonus.base - bonus.applied,
                ),
            );
            bonus.listening = { model: 'ridge-16k-v1', applied: Math.round(extra * 100) / 100 };
            bonus.applied = Math.round((bonus.applied + bonus.listening.applied) * 100) / 100;
        }
        result.score = Math.round((result.aiBonus.base + result.aiBonus.applied) * 100) / 100;
    }
    result.diagnostics ||= {};
    result.diagnostics.alignmentOffsetMs = Math.round(offset * 1000);
    result.diagnostics.excludedReferenceNotes = notes.filter(
        (n) => !scorableReference(n, policy.referenceConfidence),
    ).length;
    return result;
}
