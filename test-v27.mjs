import { kanjiRuby } from './public/ruby-parts.js';
import {
    isRowReset,
    rowReset,
    snapTime,
    snapMove,
    joinSelectedNotes,
    connectedCueBoundary,
} from './public/timeline-operations.js';
import { splitNote, restoreMelodyRange, timelineZone } from './public/timeline-tools-model.js';
import { stampRow } from './public/tap-sync-model.js';
import { shiftTiming } from './public/alignment-model.js';
// SPDX-License-Identifier: GPL-3.0-only
import {
    typedPitch,
    noteFieldPresentation,
    zoomScroll,
    visualClock,
    resolveTimelineSource,
    timelineKeyAction,
} from './public/timeline-preview-model.js';
import { readingEditorHTML, editCaptionReading } from './public/caption-reading-editor.js';
import { captionReading, captionWithRuby } from './public/caption-edit.js';
import { rubyHTML } from './public/model.js';
import { selectOutput, userMessage } from './public/user-errors.js';
import { cleanMidiOverlaps, midiBytes, midiTime } from './public/midi-model.js';
import { parseMIDI } from './public/engine.js';
import { melodyTracks, placeMelody, melodyOffset } from './public/melody-import.js';
import { CAPTION_PARTS, captionPart, captionLanes } from './public/caption-parts.js';
import { avoidCaptionOverlaps } from './public/timeline-lanes.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { scaleNoteRange } from './public/timeline-model.js';
import { allGenres, GENRES } from './public/catalog.js';
import { GuideAudio } from './public/guide-audio.js';
const notes = [
    { start: 2, end: 3, midi: 60, tempo: 120, lyric: 'あ' },
    { start: 4, end: 6, midi: 62, tempo: 60, lyric: 'い' },
];
test('Range right edge stretches notes and rests around fixed left edge', () => {
    const n = scaleNoteRange(notes, 2, 10);
    assert.deepEqual(n, [
        { start: 2, end: 4, midi: 60, tempo: 60, lyric: 'あ' },
        { start: 6, end: 10, midi: 62, tempo: 30, lyric: 'い' },
    ]);
    assert.equal(notes[1].end, 6);
});
test('Range left edge keeps final end and retains pitch and entered lyrics', () => {
    const n = scaleNoteRange(notes, 0, 6);
    assert.equal(n[0].start, 0);
    assert.equal(n[1].end, 6);
    assert.equal(n[1].start, 3);
    assert.equal(n[1].lyric, 'い');
    assert.equal(n[1].midi, 62);
    assert.equal(n[0].tempo, 80);
});
test('Range rejects reversed, negative, zero and nonfinite bounds', () => {
    for (const [a, b] of [
        [4, 4],
        [6, 2],
        [-1, 6],
        [NaN, 6],
        [0, Infinity],
    ])
        assert.throws(() => scaleNoteRange(notes, a, b));
    assert.deepEqual(scaleNoteRange([], 0, 1), []);
});
test('Custom genres follow saved order and Other defaults last', () => {
    const db = {
        songs: [{ genre: '独自' }],
        genres: ['追加'],
        genreOrder: ['独自', ...GENRES, '追加'],
    };
    assert.deepEqual(allGenres(db), [
        '独自',
        ...GENRES.filter((x) => x !== 'その他'),
        '追加',
        'その他',
    ]);
    assert.equal(allGenres({ ...db, settings: { otherGenreLast: false } }).at(-1), '追加');
    assert.equal(allGenres({ ...db, settings: { otherGenreLast: false } })[10], 'その他');
});
test('Guide starts at requested pitch, changes volume on same note, silences on rests and stop', () => {
    const gains = [],
        freqs = [];
    const param = (arr) => ({
        value: 0,
        cancelScheduledValues() {},
        setTargetAtTime(v) {
            arr.push(v);
        },
    });
    const gain = {
        gain: param(gains),
        connect() {
            return this;
        },
    };
    const osc = {
        frequency: param(freqs),
        connect() {
            return gain;
        },
        start() {},
    };
    const audio = new GuideAudio({
        currentTime: 0,
        destination: {},
        createOscillator: () => osc,
        createGain: () => gain,
    });
    audio.update(notes, 2.5, 0, true, 0.18);
    assert.equal(gains.at(-1), 0.18);
    assert.ok(Math.abs(freqs.at(-1) - 261.6256) < 0.01);
    audio.update(notes, 2.6, 0, true, 0.3);
    assert.equal(gains.at(-1), 0.3);
    audio.update(notes, 3.5, 0, true, 0.3);
    assert.equal(gains.at(-1), 0);
    audio.update(notes, 4.5, 12, true, 0.2);
    assert.ok(Math.abs(freqs.at(-1) - 587.3295) < 0.01);
    audio.stop();
    assert.equal(gains.at(-1), 0);
});
import fs from 'node:fs';
import vm from './test-vm.mjs';
import { retimeNotes } from './public/timeline-model.js';
import {
    TimelineHistory,
    retimeCue,
    splitCue,
    pasteItems,
    intersects,
    moveTimelineItems,
} from './public/timeline-edit-model.js';
export function timelineHarness() {
    const elements = new Map();
    const $ = (id) => {
        if (!elements.has(id))
            elements.set(id, {
                value: '',
                addEventListener() {},
                style: {},
                dataset: {},
                textContent: '',
                replaceChildren() {},
                append() {},
                setAttribute() {},
                removeAttribute() {},
                setPointerCapture() {},
                focus() {},
                showModal() {
                    this.open = true;
                },
                close() {
                    this.open = false;
                },
                pause() {},
                getBoundingClientRect() {
                    return { left: 0, top: 0, width: 700, height: 400 };
                },
            });
        return elements.get(id);
    };
    $('timelineZoom').value = '45';
    $('subtitleX').value = '50';
    $('subtitleBottom').value = '3';
    $('timelineAudio').duration = 0;
    const audio = {
        state: 'running',
        resume: async () => {},
        createOscillator: () => ({
            connect() {
                return { connect() {} };
            },
            start() {},
        }),
        createGain: () => ({
            gain: { value: 0, cancelScheduledValues() {}, setTargetAtTime() {} },
            connect() {},
        }),
    };
    const ctx = {
        kanjiRuby,
        isRowReset,
        rowReset,
        snapTime,
        snapMove,
        joinSelectedNotes,
        connectedCueBoundary,
        sendTimelinePreview() {},
        stopTimelinePreview() {},
        touchDialog() {},
        registerDialogState() {},
        dialogChanged() {
            return true;
        },
        splitNote,
        restoreMelodyRange,
        timelineZone,
        stampRow,
        shiftTiming,
        resetAlignmentUI() {},
        alignmentChanged() {},
        confidence: () => 'confidence',
        typedPitch,
        noteFieldPresentation,
        zoomScroll,
        visualClock,
        resolveTimelineSource,
        timelineKeyAction,
        readingEditorHTML,
        editCaptionReading,
        captionWithRuby,
        captionReading,
        rubyHTML,
        selectOutput,
        userMessage,
        cleanMidiOverlaps,
        midiBytes,
        midiTime,
        parseMIDI,
        melodyTracks,
        placeMelody,
        melodyOffset,
        confirmMenu: async () => true,
        CAPTION_PARTS,
        captionPart,
        captionLanes,
        avoidCaptionOverlaps,
        $,
        documentHandlers: {},
        document: {
            addEventListener(type, listener) {
                ctx.documentHandlers[type] = listener;
            },
            createElement: () => ({ setAttribute() {} }),
        },
        TimelineHistory,
        retimeCue,
        splitCue,
        pasteItems,
        intersects,
        moveTimelineItems,
        db: { settings: {} },
        retimeNotes,
        scaleNoteRange,
        structuredClone,
        AudioContext: function () {
            return audio;
        },
        GuideAudio: class {
            stop() {}
        },
        esc: String,
        renderRolling() {},
        toast() {},
        setInterval: () => 1,
        clearInterval() {},
        performance: { now: () => 0 },
        runJob() {},
        fetch() {
            throw Error('unexpected');
        },
    };
    $('timelineDialog').addEventListener = () => {};
    vm.createContext(ctx);
    vm.runInContext(
        fs
            .readFileSync(new URL('./public/timeline.js', import.meta.url), 'utf8')
            .replace(/^import[\s\S]*?;\r?\n/gm, '')
            .replaceAll('export ', ''),
        ctx,
    );
    let saved;
    ctx.configureTimeline({
        notes: () => notes,
        cues: () => [],
        source: async () => {
            throw Error('no audio');
        },
        apply: (n, c) => (saved = JSON.parse(JSON.stringify({ notes: n, cues: c }))),
    });
    return { ctx, $, saved: () => saved };
}
test('Timeline edge drag applies a scaled range to the editor', async () => {
    const h = timelineHarness();
    await h.ctx.openTimeline();
    const svg = h.$('timelineSvg');
    svg.onpointerdown({ target: { dataset: { scale: 'right' } }, clientX: 0, pointerId: 1 });
    svg.onpointermove({ buttons: 1, clientX: 90 });
    svg.onpointerup();
    h.$('timelineApply').onclick();
    assert.equal(h.saved().notes[0].start, 2);
    assert.equal(h.saved().notes[1].end, 8);
    assert.equal(h.saved().notes[0].tempo, 80);
});
test('Timeline adds, edits and removes caption rows even without preview audio', async () => {
    const h = timelineHarness();
    await h.ctx.openTimeline();
    h.$('timelineAddCue').onclick();
    h.$('timelineNoteLyric').value = '新しい歌詞';
    h.$('timelineStart').value = '1.23456789';
    h.$('timelineEnd').value = '2.3456789';
    h.$('timelineUpdate').onclick();
    h.$('timelineAddCue').onclick();
    h.$('timelineDeleteCue').onclick();
    h.$('timelineApply').onclick();
    assert.equal(h.saved().cues.length, 1);
    assert.equal(h.saved().cues[0].text, '新しい歌詞');
    assert.equal(h.saved().cues[0].start, 1.23456789);
    assert.equal(h.saved().cues[0].matched, true);
});
test('Timeline undo restores a drag as one operation and redo restores edited timing', async () => {
    const h = timelineHarness();
    await h.ctx.openTimeline();
    const svg = h.$('timelineSvg');
    svg.onpointerdown({
        target: { dataset: { scale: 'right' } },
        clientX: 0,
        clientY: 340,
        pointerId: 1,
    });
    svg.onpointermove({ buttons: 1, clientX: 45, clientY: 340 });
    svg.onpointermove({ buttons: 1, clientX: 90, clientY: 340 });
    svg.onpointerup();
    h.$('timelineUndo').onclick();
    h.$('timelineApply').onclick();
    assert.equal(h.saved().notes[1].end, 6);
    h.$('timelineRedo').onclick();
    h.$('timelineApply').onclick();
    assert.equal(h.saved().notes[1].end, 8);
});
test('Timeline right drag selects multiple notes for copy/paste and leaves originals unchanged', async () => {
    const h = timelineHarness();
    await h.ctx.openTimeline();
    const svg = h.$('timelineSvg');
    svg.onpointerdown({
        button: 2,
        preventDefault() {},
        target: { dataset: {} },
        clientX: 80,
        clientY: 200,
        pointerId: 1,
    });
    svg.onpointermove({ buttons: 2, clientX: 300, clientY: 300 });
    svg.onpointerup({});
    assert.equal(h.$('timelineSelection').textContent, '2項目を選択');
    h.ctx.copySelection();
    h.ctx.pasteSelection(10);
    h.$('timelineApply').onclick();
    const n = h.saved().notes;
    assert.deepEqual(
        n.map((x) => x.start),
        [2, 4, 10, 12],
    );
    assert.equal(n[3].end, 14);
});
test('Paused timeline click seeks; blank double click clears selection without creating captions', async () => {
    const h = timelineHarness();
    await h.ctx.openTimeline();
    const svg = h.$('timelineSvg');
    svg.onpointerdown({
        button: 0,
        target: { dataset: {}, closest: () => null },
        clientX: 180,
        clientY: 60,
        pointerId: 1,
    });
    svg.onpointermove({ buttons: 1, clientX: 225, clientY: 60 });
    svg.onpointerup({});
    assert.equal(h.ctx.previewTime(), 5);
    svg.ondblclick({ target: { closest: () => null }, clientX: 225, clientY: 110 });
    h.$('timelineApply').onclick();
    assert.equal(h.saved().cues.length, 0);
    assert.equal(h.$('timelineSelection').textContent, '');
});

test('Numeric timeline edits update captions immediately and retain undo/redo', async () => {
    const h = timelineHarness();
    await h.ctx.openTimeline();
    h.$('timelineAddCue').onclick();
    h.$('timelineStart').value = '1';
    h.$('timelineStart').oninput();
    h.$('timelineStart').onblur();
    h.$('timelineEnd').value = '4';
    h.$('timelineEnd').oninput();
    h.$('timelineEnd').onblur();
    h.$('timelineApply').onclick();
    assert.equal(h.saved().cues[0].start, 1);
    assert.equal(h.saved().cues[0].end, 4);
    h.$('timelineUndo').onclick();
    h.$('timelineApply').onclick();
    assert.equal(h.saved().cues[0].end, 3);
    h.$('timelineRedo').onclick();
    h.$('timelineApply').onclick();
    assert.equal(h.saved().cues[0].end, 4);
});
