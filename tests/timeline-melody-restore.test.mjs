// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
    splitNote,
    restoreMelodyRange,
    timelineZone,
    editedLyricsText,
} from '../public/timeline-tools-model.js';
import { splitKaraoke, joinKaraoke } from '../public/karaoke-data.js';
import { timelineHarness } from './helpers/timeline-harness.mjs';
test('Restore replaces only the given interval, clips edges and keeps melody attributes', () => {
    const notes = [{ start: 0, end: 10, midi: 50 }],
        ref = [
            { start: 2, end: 4, midi: 60, lyric: '君', part: 'heart' },
            { start: 6, end: 8, midi: 62 },
        ];
    const r = restoreMelodyRange(notes, ref, 3, 7);
    assert.deepEqual(
        r.map((n) => [n.start, n.end, n.midi]),
        [
            [0, 3, 50],
            [3, 4, 60],
            [6, 7, 62],
            [7, 10, 50],
        ],
    );
    assert.equal(r[1].lyric, '君');
    assert.equal(r[1].part, 'heart');
    assert.equal(notes[0].end, 10);
    assert.equal(ref[0].start, 2);
    assert.throws(() => restoreMelodyRange(notes, [], 2, 3));
    assert.throws(() => restoreMelodyRange(notes, ref, 3, 3));
});
test('Note split preserves pitch and part, supports short notes and rejects outside cursor', () => {
    const n = { start: 1, end: 1.01, midi: 60, part: 'spade', lyric: 'あ' },
        r = splitNote(n, 1.005);
    assert.equal(r[0].end, 1.005);
    assert.equal(r[1].start, 1.005);
    assert.equal(r[1].part, 'spade');
    assert.equal(n.end, 1.01);
    for (const t of [0, 1, 1.01, NaN]) assert.throws(() => splitNote(n, t));
});
test('Lyrics source whitespace and reference melody remain local across split/join', () => {
    const song = {
        lyricText: '  元の 歌詞\n\n次の行  \n',
        cues: [{ text: '編集結果', start: 1, end: 2 }],
        notes: [{ start: 0, end: 1, midi: 60 }],
        melodyOriginal: [{ start: 0, end: 1, midi: 62, lyric: '元', part: 'heart' }],
    };
    const p = splitKaraoke(song),
        r = joinKaraoke(p.lyrics, p.karaoke, p.pitch);
    assert.equal(r.lyricText, song.lyricText);
    assert.deepEqual(r.melodyOriginal, song.melodyOriginal);
    assert.equal(p.pitch.originalNotes[0].lyric, undefined);
    assert.ok(!JSON.stringify(p.karaoke).includes('元'));
    assert.equal(editedLyricsText(r.cues), '編集結果');
});
test('Objects move without resizing at their right edge; only bands resize', async () => {
    const h = timelineHarness();
    await h.ctx.openTimeline();
    const svg = h.$('timelineSvg'),
        target = {
            dataset: { kind: 'note', index: '0' },
            closest() {
                return this;
            },
        };
    svg.onpointerdown({ button: 0, target, clientX: 134, clientY: 256, pointerId: 1 });
    svg.onpointermove({ buttons: 1, clientX: 179, clientY: 256 });
    svg.onpointerup({});
    h.$('timelineApply').onclick();
    assert.equal(h.saved().notes[0].start, 3);
    assert.equal(h.saved().notes[0].end, 4);
    assert.ok(!svg.innerHTML.includes('timelineCursorGrab'));
});
test('MIDI zone double click does not create or remove notes', async () => {
    const h = timelineHarness();
    await h.ctx.openTimeline();
    const svg = h.$('timelineSvg');
    svg.ondblclick({ target: { closest: () => null }, clientX: 450, clientY: 270 });
    h.$('timelineApply').onclick();
    assert.equal(h.saved().notes.length, 2);
    assert.equal(h.saved().cues.length, 0);
    svg.ondblclick({
        target: { closest: () => ({ dataset: { kind: 'note', index: '2' } }) },
        clientX: 450,
        clientY: 270,
    });
    h.$('timelineApply').onclick();
    assert.equal(h.saved().notes.length, 2);
    assert.equal(timelineZone(200, 0), 'note');
    assert.equal(timelineZone(110, 0), 'cue');
});
test('Range restore and offset are undoable; melody reference does not change with edits', async () => {
    const h = timelineHarness();
    let saved;
    h.ctx.configureTimeline({
        notes: () => [{ start: 0, end: 5, midi: 50 }],
        reference: () => [{ start: 1, end: 3, midi: 60 }],
        cues: () => [{ text: '歌詞', start: 1, end: 2 }],
        source: async () => {
            throw Error('none');
        },
        apply: (n, c) =>
            (saved = { n: JSON.parse(JSON.stringify(n)), c: JSON.parse(JSON.stringify(c)) }),
    });
    await h.ctx.openTimeline();
    h.$('timelineRestoreStart').value = 1;
    h.$('timelineRestoreEnd').value = 3;
    h.$('timelineRestore').onclick();
    h.$('timelineApply').onclick();
    assert.deepEqual(
        saved.n.map((n) => n.midi),
        [50, 60, 50],
    );
    h.$('timelineUndo').onclick();
    h.$('timelineApply').onclick();
    assert.equal(saved.n.length, 1);
    h.$('timelineOffset').value = 2;
    h.$('timelineOffsetApply').onclick();
    h.$('timelineApply').onclick();
    assert.equal(saved.c[0].start, 3);
    h.$('timelineUndo').onclick();
    h.$('timelineApply').onclick();
    assert.equal(saved.c[0].start, 1);
});
test('Integrated tap start and end passes do not shift other rows', async () => {
    const h = timelineHarness();
    let c;
    h.ctx.configureTimeline({
        notes: () => [],
        cues: () => [
            { text: '一', start: 0, end: 1 },
            { text: '二', start: 2, end: 3 },
        ],
        source: async () => {
            throw Error('none');
        },
        apply: (_, cs) => (c = JSON.parse(JSON.stringify(cs))),
    });
    await h.ctx.openTimeline();
    h.ctx.seek(4);
    h.$('timelineTapStart').onclick();
    h.ctx.seek(6);
    h.$('timelineTapStart').onclick();
    h.$('timelineTapRestart').onclick();
    h.ctx.seek(5);
    h.$('timelineTapEnd').onclick();
    h.ctx.seek(7);
    h.$('timelineTapEnd').onclick();
    h.$('timelineApply').onclick();
    assert.deepEqual(
        c.map((x) => [x.start, x.end]),
        [
            [4, 5],
            [6, 7],
        ],
    );
});
test('UI removes obsolete manual/scale/display controls, retains synchronization inside preview', () => {
    const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8'),
        preview = html.split(/<dialog\s+id="timelineDialog"\s*>/)[1].split('</dialog>')[0];
    for (const id of ['cueEditor', 'lyricScale', 'anchorA', 'syncDialog', 'timelineDisplayAt'])
        assert.ok(!html.includes('id="' + id + '"'));
    for (const id of ['timelineOffset', 'timelineRestoreMode'])
        assert.ok(preview.includes('id="' + id + '"'));
    for (const id of ['timelineSyncDialog', 'timelineTapDialog'])
        assert.ok(html.includes('id="' + id + '"'));
    const src = fs.readFileSync(new URL('../public/editor.js', import.meta.url), 'utf8');
    assert.match(src, /lyricText:\s*\$\('lyricText'\)\.value/);
    assert.doesNotMatch(src, /\$\('lyricText'\)\.value\s*=\s*cues\.map/);
});
