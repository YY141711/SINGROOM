// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { progressAt, shiftTiming, validateAlignedCues } from '../public/alignment-model.js';
import { effectiveCues, captionProgress } from '../public/model.js';
test('word progress clamps and excludes missing timestamps', () => {
    assert.equal(progressAt({ start: 2, end: 4 }, 1), 0);
    assert.equal(progressAt({ start: 2, end: 4 }, 3), 0.5);
    assert.equal(progressAt({ start: 2, end: 4 }, 9), 1);
    assert.equal(progressAt({ start: null, end: null }, 3), 0);
});
test('all hierarchical timestamps receive offset and drift correction', () => {
    const c = shiftTiming(
        {
            start: 1,
            end: 4,
            words: [
                {
                    start: 2,
                    end: 3,
                    mora: [{ start: 2, end: 2.5 }],
                    phonemes: [{ start: 2, end: 2.2 }],
                },
            ],
        },
        2,
        5,
    );
    assert.equal(c.end, 13);
    assert.equal(c.words[0].end, 11);
    assert.equal(c.words[0].mora[0].end, 10);
    assert.equal(c.words[0].phonemes[0].start, 9);
});
test('unmatched cues never enter playback, partial matched cues remain visible', () => {
    assert.equal(
        effectiveCues({
            cues: [
                { start: 1, end: 2, text: 'a', matched: false },
                { start: 3, end: 4, text: 'b', matched: true, status: 'partial' },
            ],
        }).length,
        1,
    );
});
test('reading-only words retain legacy line progression', () => {
    assert.equal(
        captionProgress(
            {
                start: 0,
                end: 4,
                words: [{ surface: '未来', start: null, end: null, matched: false }],
            },
            2,
        ),
        0.5,
    );
});
test('word progress uses explicit ends instead of stretching across rests', () => {
    assert.equal(
        captionProgress(
            {
                start: 0,
                end: 10,
                words: [
                    { text: 'a', start: 0, end: 1 },
                    { text: 'b', start: 9, end: 10 },
                ],
            },
            5,
        ),
        0.5,
    );
});
test('manual word timings must stay inside the line and preserve ordering', () => {
    assert.throws(() => validateAlignedCues([{ start: 1, end: 3, words: [{ start: 0, end: 2 }] }]));
    assert.doesNotThrow(() => validateAlignedCues([{ start: null, end: null, matched: false }]));
    assert.throws(() =>
        validateAlignedCues([
            {
                start: 0,
                end: 3,
                words: [
                    { start: 0, end: 2 },
                    { start: 1, end: 3 },
                ],
            },
        ]),
    );
});
