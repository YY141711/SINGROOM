// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { rollingItems, renderRolling } from '../public/rolling-lyrics.js';
import { rowReset } from '../public/timeline-operations.js';
import { splitCueKeepingText } from '../public/timeline-edit-model.js';
test('A row reset inside a sung caption preserves its timing and progress', () => {
    const cue = { start: 1, end: 5, text: 'test' };
    const cues = [cue, rowReset(3)];
    assert.equal(rollingItems(cues, 3.5).slots[0].cue.start, 1);
    const root = {};
    renderRolling(root, cues, 3.5);
    assert.match(root.innerHTML, /clip-path:inset\(0 37.5%/);
});
test('Time-only caption split preserves text, reading, part and does not mutate input', () => {
    const cue = {
        text: '未来',
        ruby: [{ text: '未来', reading: 'あした' }],
        part: 'heart',
        start: 0,
        end: 4,
    };
    const pieces = splitCueKeepingText(cue, 2);
    assert.deepEqual(
        pieces.map((c) => c.text),
        ['未来', '未来'],
    );
    assert.deepEqual(
        pieces.map((c) => [c.start, c.end]),
        [
            [0, 2],
            [2, 4],
        ],
    );
    assert.equal(pieces[1].ruby[0].reading, 'あした');
    assert.equal(cue.end, 4);
});
