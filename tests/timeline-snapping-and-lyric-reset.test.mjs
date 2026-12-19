// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    rowReset,
    snapTime,
    snapMove,
    joinSelectedNotes,
    connectedCueBoundary,
} from '../public/timeline-operations.js';
import { rollingItems, lyricSlots } from '../public/rolling-lyrics.js';
import { retimeCue, splitCue } from '../public/timeline-edit-model.js';
import { readingEditorHTML, editCaptionReading } from '../public/caption-reading-editor.js';
import { splitKaraoke, joinKaraoke, validateOkm } from '../public/karaoke-data.js';
import { rubyHTML } from '../public/model.js';
import { timelineKeyAction } from '../public/timeline-preview-model.js';
import { timelineHarness } from './helpers/timeline-harness.mjs';

test('Row reset partitions lyrics, prevents preloading across the marker and starts top even with continuation', () => {
    const cues = [
        { text: '前', start: 0, end: 2 },
        rowReset(5),
        { text: '新しい一行', start: 6, end: 7, lineBreak: false },
        { text: '次', start: 8, end: 9 },
    ];
    assert.equal(rollingItems(cues, 4).slots[0].cue.text, '前');
    assert.equal(rollingItems(cues, 4).slots[1], null);
    assert.equal(rollingItems(cues, 5).slots[0].cue.text, '新しい一行');
    assert.equal(rollingItems(cues, 7).slots[0].cue.text, '新しい一行');
    assert.equal(rollingItems(cues, 0).slots[0].cue.text, '前');
    const gap = [
        { start: 0, end: 1 },
        { start: 5, end: 6 },
        { start: 8, end: 9 },
        { start: 10, end: 11 },
    ];
    assert.deepEqual(
        lyricSlots(gap, 3).map((x) => x.index),
        [3, 1, 2],
    );
});
test('Marker persistence keeps timing only in OKM and fixed span when moved', () => {
    const reset = rowReset(5),
        parts = splitKaraoke({ cues: [{ text: '君', start: 0, end: 1 }, reset] });
    assert.equal(parts.karaoke.lines[1].lineReset, true);
    assert.equal(parts.lyrics.lines[1].kind, undefined);
    const result = joinKaraoke(parts.lyrics, parts.karaoke, parts.pitch);
    assert.equal(result.cues[1].kind, 'line-reset');
    assert.deepEqual(retimeCue(reset, 10, 20), { ...reset, start: 10, end: 10.001 });
    assert.equal(reset.start, 5);
    assert.throws(() =>
        validateOkm({
            ...parts.karaoke,
            lines: parts.karaoke.lines.map((l) => ({ ...l, lineReset: 'yes' })),
        }),
    );
});
test('Selected note joins extend starts or ends, preserve outer notes and never touch unselected notes', () => {
    const notes = [
        { start: 1, end: 2, midi: 60, part: 'heart' },
        { start: 4, end: 5, midi: 62 },
        { start: 7, end: 8, midi: 64 },
        { start: 9, end: 10, midi: 65 },
    ];
    const starts = joinSelectedNotes(notes, [2, 0, 1], 'starts');
    assert.deepEqual(
        starts.map((n) => [n.start, n.end]),
        [
            [1, 2],
            [2, 5],
            [5, 8],
            [9, 10],
        ],
    );
    assert.equal(starts[0].part, 'heart');
    const ends = joinSelectedNotes(notes, [0, 1, 2], 'ends');
    assert.deepEqual(
        ends.map((n) => [n.start, n.end]),
        [
            [1, 4],
            [4, 7],
            [7, 8],
            [9, 10],
        ],
    );
    assert.deepEqual(joinSelectedNotes(notes, [0, 2], 'starts'), notes);
    assert.deepEqual(joinSelectedNotes(notes, [0, 2], 'ends'), notes);
    assert.equal(notes[0].end, 2);
    assert.equal(notes[1].start, 4);
    assert.deepEqual(joinSelectedNotes(notes, [0], 'starts'), notes);
});
test('Snapping chooses a nearby object edge or playhead in pixel-derived tolerance, otherwise preserves time', () => {
    assert.equal(snapTime(4.94, [5, 8], 0.1), 5);
    assert.equal(snapTime(4.8, [5, 8], 0.1), 4.8);
    assert.equal(snapMove(2.94, [1, 2], [5], 0.1), 3);
    assert.equal(snapMove(3, [1, 2], [5], 0.1), 3);
    assert.equal(snapTime(-1, [0], 0.1), 0);
});
test('Connected subtitle boundary only links neighbors on the same lane and excludes markers', () => {
    const c = [{ start: 0, end: 2 }, { start: 2, end: 4 }, rowReset(2)];
    assert.deepEqual(
        connectedCueBoundary(c, [0, 0, 0], 90, 45, 110, () => 100),
        { previous: 0, next: 1 },
    );
    assert.equal(
        connectedCueBoundary(c, [0, 1, 0], 90, 45, 110, () => 100),
        null,
    );
    assert.equal(
        connectedCueBoundary(c, [0, 0, 0], 140, 45, 110, () => 100),
        null,
    );
});
test('Absent readings can be entered independently without erasing another unannotated kanji run', () => {
    const c = { text: '君と未来へ', start: 0, end: 4 };
    assert.ok(readingEditorHTML(c, 0).includes('data-empty="true"'));
    const a = editCaptionReading(c, 'ruby', 0, 0, 'きみ');
    assert.ok(rubyHTML(a).includes('きみ'));
    assert.ok(readingEditorHTML(a, 0).includes('未来のふりがな'));
    const b = editCaptionReading(a, 'ruby', 2, 0, 'あした');
    assert.ok(rubyHTML(b).includes('きみ'));
    assert.ok(rubyHTML(b).includes('あした'));
    assert.equal(c.ruby, undefined);
    const p = splitKaraoke({ cues: [b] });
    assert.ok(rubyHTML(joinKaraoke(p.lyrics, p.karaoke, p.pitch).cues[0]).includes('あした'));
});
test('Splits preserve kanji readings with kana anchors and retain editable candidates inside kanji', () => {
    const c = {
        text: '歩いて未来へ',
        start: 0,
        end: 10,
        ruby: [{ text: '歩いて未来へ', reading: 'あるいてみらいへ' }],
    };
    const [a, b] = splitCue(c, 3, false, 3);
    assert.ok(rubyHTML(a).includes('ある'));
    assert.ok(rubyHTML(b).includes('みらい'));
    const halves = splitCue(
        { text: '未来', start: 0, end: 2, ruby: [{ text: '未来', reading: 'みらい' }] },
        1,
        false,
        1,
    );
    assert.equal(halves.map((c) => c.ruby.map((p) => p.reading || '').join('')).join(''), 'みらい');
    assert.ok(halves.every((c) => c.readingCandidates.length));
});
test('Geometric band edge wins over band body, selected captions retain lengths on body movement', async () => {
    const h = timelineHarness();
    h.ctx.configureTimeline({
        notes: () => [],
        cues: () => [
            { text: '一', start: 2, end: 3 },
            { text: '二', start: 5, end: 6 },
        ],
        source: async () => {
            throw Error('none');
        },
        apply: (n, c) => (h.result = c),
    });
    await h.ctx.openTimeline();
    const svg = h.$('timelineSvg');
    svg.onpointerdown({
        button: 0,
        target: { dataset: { bandMove: 'cue' } },
        clientX: 269,
        clientY: 150,
        pointerId: 1,
    });
    svg.onpointermove({ buttons: 1, clientX: 359, clientY: 150 });
    svg.onpointerup({});
    h.$('timelineApply').onclick();
    assert.equal(h.result[0].start, 2);
    assert.ok(h.result[1].end > 7.9);
    assert.equal(h.result[0].end - h.result[0].start, 1.5);
    h.$('timelineUndo').onclick();
    svg.onpointerdown({
        button: 0,
        target: { dataset: { bandMove: 'cue' } },
        clientX: 160,
        clientY: 150,
        pointerId: 1,
    });
    svg.onpointermove({ buttons: 1, clientX: 205, clientY: 150 });
    svg.onpointerup({});
    h.$('timelineApply').onclick();
    assert.equal(h.result[0].start, 3);
    assert.equal(h.result[0].end, 4);
});
test('Dragging a shared boundary retimes word timing and is one undoable operation', async () => {
    const h = timelineHarness();
    h.ctx.configureTimeline({
        notes: () => [],
        cues: () => [
            { text: '一', start: 0, end: 2, words: [{ surface: '一', start: 0, end: 2 }] },
            { text: '二', start: 2, end: 4 },
        ],
        source: async () => {
            throw Error('none');
        },
        apply: (n, c) => (h.result = c),
    });
    await h.ctx.openTimeline();
    const svg = h.$('timelineSvg');
    svg.onpointerdown({
        button: 0,
        target: { dataset: { kind: 'cue', index: '1' } },
        clientX: 90,
        clientY: 110,
        pointerId: 1,
    });
    svg.onpointermove({ buttons: 1, clientX: 135, clientY: 110 });
    svg.onpointerup({});
    h.$('timelineApply').onclick();
    assert.equal(h.result[0].end, 3);
    assert.equal(h.result[1].start, 3);
    assert.equal(h.result[0].words[0].end, 3);
    assert.equal(h.result[1].end, 4);
    h.$('timelineUndo').onclick();
    h.$('timelineApply').onclick();
    assert.equal(h.result[0].end, 2);
    assert.equal(h.result[1].start, 2);
});
test('Ctrl+A selects objects while preserving native select-all inside a text field', () => {
    assert.equal(
        timelineKeyAction({ key: 'a', ctrlKey: true, target: { closest: () => null } }),
        'selectAll',
    );
    const el = { tagName: 'INPUT', type: 'text' };
    assert.equal(
        timelineKeyAction({ key: 'a', ctrlKey: true, target: { closest: () => el } }),
        'input',
    );
});

test('Tap synchronization skips control markers in both independent timing passes', async () => {
    const h = timelineHarness();
    h.ctx.configureTimeline({
        notes: () => [],
        cues: () => [
            { text: '一', start: 0, end: 1 },
            rowReset(2),
            { text: '二', start: 3, end: 4 },
        ],
        source: async () => {
            throw Error('none');
        },
        apply: (n, c) => (h.result = c),
    });
    await h.ctx.openTimeline();
    h.ctx.seek(5);
    h.$('timelineTapStart').onclick();
    h.ctx.seek(7);
    h.$('timelineTapStart').onclick();
    h.$('timelineTapRestart').onclick();
    h.ctx.seek(6);
    h.$('timelineTapEnd').onclick();
    h.ctx.seek(8);
    h.$('timelineTapEnd').onclick();
    h.$('timelineApply').onclick();
    assert.deepEqual(JSON.parse(JSON.stringify(h.result.map((c) => [c.start, c.end]))), [
        [5, 6],
        [2, 2.001],
        [7, 8],
    ]);
});
