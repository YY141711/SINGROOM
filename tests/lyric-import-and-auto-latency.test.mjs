// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCaptions, repairCaptionEnds } from '../public/model.js';
test('Zero duration captions extend to next later row without discarding text', () => {
    const cues = parseCaptions(
        '1\n00:00:01.123456 --> 00:00:01.123456\nA\n\n2\n00:00:03.5 --> 00:00:04\nB',
    );
    assert.deepEqual(
        cues.map((c) => [c.start, c.end, c.text]),
        [
            [1.123456, 3.5, 'A'],
            [3.5, 4, 'B'],
        ],
    );
});
test('Duplicate timestamps use a strictly later start, final row has a finite fallback', () => {
    const input = [
            { start: 1, end: 1, text: 'A' },
            { start: 1, end: 1, text: 'B' },
            { start: 4, end: 4, text: 'C' },
        ],
        out = repairCaptionEnds(input);
    assert.deepEqual(
        out.map((c) => c.end),
        [4, 4, 9],
    );
    assert.equal(input[0].end, 1);
});
import { AutoMicLatency } from '../public/auto-latency.js';
import { introductionKind } from '../public/introduction-model.js';
test('first launch and update notices have separate persistent states', () => {
    assert.equal(introductionKind({ firstRunPending: true }, '2.13.0'), 'walkthrough');
    assert.equal(introductionKind({}, '2.13.0'), 'release');
    assert.equal(introductionKind({ seenReleaseVersion: '2.13.0' }, '2.13.0'), null);
    assert.equal(introductionKind({ seenReleaseVersion: '2.12.0' }, '2.13.0'), 'release');
});
test('auto latency follows reliable transitions slowly and ignores uncertain/flat singing', () => {
    const notes = Array.from({ length: 30 }, (_, i) => ({
        start: i * 0.5,
        end: (i + 1) * 0.5,
        midi: 60 + [0, 2, 4, 5, 7, 4][i % 6],
    }));
    const auto = new AutoMicLatency(100),
        flat = new AutoMicLatency(100),
        bad = new AutoMicLatency(100);
    for (let t = 0.24; t < 15; t += 0.08) {
        const n = notes.find((n) => n.start <= t - 0.2 && n.end > t - 0.2);
        if (n) {
            auto.update(t, { midi: n.midi, confidence: 0.99 }, notes);
            flat.update(t, { midi: 60, confidence: 0.99 }, notes);
            bad.update(t, { midi: n.midi, confidence: 0.5 }, notes);
        }
    }
    assert.ok(auto.value > 100 && auto.value <= 140);
    assert.equal(flat.value, 100);
    assert.equal(bad.value, 100);
});
