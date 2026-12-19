// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { timelineHarness } from './helpers/timeline-harness.mjs';
import { melodyOffset, placeMelody } from '../public/melody-import.js';
import { midiBytes } from '../public/midi-model.js';
async function pending(
    h,
    notes = [
        { start: 2, end: 3, midi: 72 },
        { start: 4, end: 5, midi: 74 },
    ],
) {
    const b = midiBytes(notes);
    h.$('timelineMidiFile').files = [
        { name: 'a.mid', size: b.length, arrayBuffer: async () => b.buffer },
    ];
    await h.$('timelineMidiFile').onchange();
}
test('Ghost uses the exact placement offset, remains out of hit testing and does not change saved notes', async () => {
    const h = timelineHarness();
    await h.ctx.openTimeline();
    await pending(h);
    assert.ok(h.$('timelineSvg').innerHTML.includes('timelineImportGhost'));
    assert.ok(
        h.$('timelineSvg').innerHTML.includes('pointer-events="none" aria-label="取り込み前'),
    );
    assert.equal(h.ctx.pendingOffset(), 0);
    h.$('timelineImportMode').value = 'insert';
    h.$('timelineImportMode').onchange();
    h.ctx.seek(7);
    assert.equal(Number(h.$('timelineImportAt').value), 7);
    assert.equal(h.ctx.pendingOffset(), 5);
    assert.equal(h.ctx.pendingMelodyEnd(), 10);
    h.$('timelineApply').onclick();
    assert.deepEqual(
        h.saved().notes.map((n) => n.start),
        [2, 4],
    );
    assert.equal(h.ctx.pendingMelodyEnd(), 0);
});
test('Follow switches between playhead synchronization and a manually fixed import position', async () => {
    const h = timelineHarness();
    await h.ctx.openTimeline();
    await pending(h);
    h.$('timelineImportMode').value = 'insert';
    h.$('timelineImportMode').onchange();
    h.ctx.seek(6);
    assert.equal(h.$('timelineImportAt').disabled, true);
    h.$('timelineImportFollow').checked = false;
    h.$('timelineImportFollow').onchange();
    h.$('timelineImportAt').value = '8.25';
    h.$('timelineImportAt').oninput();
    h.ctx.seek(3);
    assert.equal(h.ctx.pendingOffset(), 6.25);
    assert.equal(h.$('timelineImportAt').disabled, false);
    h.$('timelineImportFollow').checked = true;
    h.$('timelineImportFollow').onchange();
    assert.equal(Number(h.$('timelineImportAt').value), 3);
    await h.$('timelineImportTrack').onclick();
    h.$('timelineApply').onclick();
    assert.ok(h.saved().notes.some((n) => n.start === 3 && n.midi === 72));
});
test('Cancellation clears the ghost and does not create Undo or import on apply', async () => {
    const h = timelineHarness();
    await h.ctx.openTimeline();
    await pending(h);
    h.$('timelineImportCancel').onclick();
    assert.ok(!h.$('timelineSvg').innerHTML.includes('timelineImportGhost'));
    assert.equal(h.$('timelineUndo').disabled, true);
    assert.equal(h.$('timelineImportOptions').hidden, true);
    h.$('timelineApply').onclick();
    assert.deepEqual(
        h.saved().notes.map((n) => n.midi),
        [60, 62],
    );
});
test('Browser context menu is suppressed only during preview editing without stopping app menu events', async () => {
    const h = timelineHarness();
    let prevented = 0,
        stopped = 0;
    const event = {
        preventDefault() {
            prevented++;
        },
        stopPropagation() {
            stopped++;
        },
    };
    h.ctx.documentHandlers.contextmenu(event);
    assert.equal(prevented, 0);
    await h.ctx.openTimeline();
    h.ctx.documentHandlers.contextmenu(event);
    assert.equal(prevented, 1);
    assert.equal(stopped, 0);
    h.$('timelineApply').onclick();
    h.ctx.documentHandlers.contextmenu(event);
    assert.equal(prevented, 1);
});
test('Cancelled late file parsing cannot resurrect the pending preview', async () => {
    const h = timelineHarness();
    await h.ctx.openTimeline();
    let resolve;
    h.$('timelineMidiFile').files = [
        { name: 'a.mid', size: 10, arrayBuffer: () => new Promise((r) => (resolve = r)) },
    ];
    const work = h.$('timelineMidiFile').onchange();
    h.$('timelineImportCancel').onclick();
    resolve(midiBytes([{ start: 0, end: 1, midi: 60 }]).buffer);
    await work;
    assert.equal(h.$('timelineImportOptions').hidden, true);
    assert.ok(!h.$('timelineSvg').innerHTML.includes('timelineImportGhost'));
});
test('Ghost offset is identical to committed imported notes, including initial file rests', () => {
    const ns = [
            { start: 2, end: 3, midi: 72 },
            { start: 4, end: 5, midi: 74 },
        ],
        offset = melodyOffset(ns, 'insert', 8);
    assert.equal(offset, 6);
    assert.deepEqual(
        placeMelody([], ns, 'insert', 8).map((n) => n.start),
        ns.map((n) => n.start + offset),
    );
    assert.equal(melodyOffset(ns, 'replace'), 0);
});

test('Selected note moves one semitone with up/down, preserves time and supports Undo/Redo', async () => {
    const h = timelineHarness();
    await h.ctx.openTimeline();
    h.ctx.choose('note', 0);
    const key = async (value) =>
        h.ctx.handleTimelineKey({
            key: value,
            target: { tagName: 'svg', closest: () => null },
            preventDefault() {},
            stopPropagation() {},
        });
    await key('ArrowUp');
    h.$('timelineApply').onclick();
    assert.equal(h.saved().notes[0].midi, 61);
    assert.equal(h.saved().notes[0].start, 2);
    h.$('timelineUndo').onclick();
    h.$('timelineApply').onclick();
    assert.equal(h.saved().notes[0].midi, 60);
    h.$('timelineRedo').onclick();
    h.$('timelineApply').onclick();
    assert.equal(h.saved().notes[0].midi, 61);
});
test('Multi-selected note pitches move together and held up/down keys repeat within MIDI range', async () => {
    const h = timelineHarness();
    await h.ctx.openTimeline();
    await h.ctx.handleTimelineKey({
        key: 'a',
        ctrlKey: true,
        target: { tagName: 'svg', closest: () => null },
        preventDefault() {},
        stopPropagation() {},
    });
    await h.ctx.handleTimelineKey({
        key: 'ArrowDown',
        repeat: true,
        target: { tagName: 'svg', closest: () => null },
        preventDefault() {},
        stopPropagation() {},
    });
    h.$('timelineApply').onclick();
    assert.deepEqual(
        h.saved().notes.map((n) => n.midi),
        [59, 61],
    );
});
// SPDX-License-Identifier: GPL-3.0-only
test('Confirmation freezes the displayed import destination and resumes following if cancelled', async () => {
    const h = timelineHarness();
    await h.ctx.openTimeline();
    await pending(h);
    h.$('timelineImportMode').value = 'insert';
    h.$('timelineImportMode').onchange();
    h.ctx.seek(3);
    let resolve;
    h.ctx.confirmMenu = () => new Promise((r) => (resolve = r));
    const work = h.$('timelineImportTrack').onclick();
    h.ctx.seek(8);
    assert.equal(Number(h.$('timelineImportAt').value), 3);
    resolve(false);
    await work;
    assert.equal(Number(h.$('timelineImportAt').value), 8);
    assert.equal(h.$('timelineUndo').disabled, true);
    assert.equal(h.$('timelineImportOptions').hidden, false);
});
