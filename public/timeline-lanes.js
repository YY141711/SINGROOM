// SPDX-License-Identifier: GPL-3.0-only
import { captionLanes } from './caption-parts.js';
export function avoidCaptionOverlaps(cues, indices, direction = 1) {
    const displayed = captionLanes(cues);
    const moving = new Set(indices);
    const reserved = cues.flatMap((cue, index) =>
        !moving.has(index) && cue.kind !== 'line-reset' ? [{ ...cue, lane: displayed[index] }] : [],
    );
    for (const index of indices) {
        const cue = cues[index];
        if (!cue || cue.kind === 'line-reset') continue;
        const preferred = Math.max(0, Math.min(7, Math.round(cue.lane ?? displayed[index] ?? 0)));
        const lanes = Array.from({ length: 8 }, (_, lane) => lane).sort(
            (a, b) => Math.abs(a - preferred) - Math.abs(b - preferred) || direction * (b - a),
        );
        const lane = lanes.find(
            (lane) =>
                !reserved.some(
                    (other) =>
                        (other.lane || 0) === lane &&
                        other.start < cue.end &&
                        other.end > cue.start,
                ),
        );
        if (lane === undefined) return { cues, blocked: true };
        cue.lane = lane;
        reserved.push(cue);
    }
    return { cues, blocked: false };
}
