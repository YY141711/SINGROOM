// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanMidiOverlaps, midiBytes } from '../public/midi-model.js';
import { parseMIDI } from '../public/engine.js';
import { scaleNoteRange } from '../public/timeline-model.js';
test('Overlap repair preserves onsets, metadata, input and reports original positions', () => {
    const input = [
        { start: 1, end: 5, midi: 60, part: 'heart' },
        { start: 2, end: 3, midi: 62 },
        { start: 2, end: 4, midi: 64 },
        { start: 3, end: 3.00001, midi: 65 },
    ];
    const copy = structuredClone(input),
        r = cleanMidiOverlaps(input);
    assert.deepEqual(input, copy);
    assert.deepEqual(
        r.notes.map((n) => [n.start, n.end, n.midi]),
        [
            [1, 2, 60],
            [2, 3, 64],
            [3, 3.00001, 65],
        ],
    );
    assert.equal(r.notes[0].part, 'heart');
    assert.equal(r.repairs.length, 3);
    assert.deepEqual(r.repairs[0], {
        index: 1,
        start: 2,
        end: 5,
        midi: 60,
        action: '重なる末尾を削除',
    });
    assert.deepEqual(cleanMidiOverlaps(r.notes).repairs, []);
});
test('Tiny positive notes scale and MIDI export retains an audible tick', () => {
    const notes = [{ start: 0, end: 0.00001, midi: 60 }];
    assert.equal(scaleNoteRange(notes, 0, 0.000001)[0].end, 0.000001);
    const result = parseMIDI(midiBytes(notes).buffer);
    assert.equal(result[0].notes.length, 1);
    assert.ok(result[0].notes[0].end > 0);
    assert.throws(() => midiBytes([{ start: 0, end: 0, midi: 60 }]), /音符 1/);
});
test('Adjacent notes do not produce false overlap warnings; invalid notes identify location', () => {
    assert.equal(
        cleanMidiOverlaps([
            { start: 0, end: 1, midi: 60 },
            { start: 1, end: 2, midi: 61 },
        ]).repairs.length,
        0,
    );
    assert.throws(() => cleanMidiOverlaps([{ start: 3, end: 2, midi: 60 }]), /音符 1.*開始 3/);
});
