// SPDX-License-Identifier: GPL-3.0-only
import { evaluate } from '../public/engine.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { alignmentReadingHints, preserveUncertainAlignment } from '../public/alignment-preserve.js';
import { visibleCue } from '../public/alignment-model.js';
import { markDialogClean, registerDialogState, dialogChanged } from '../public/dialog-dirty.js';
import { PitchTracker } from '../public/microphone.js';
import { lyricSlots } from '../public/rolling-lyrics.js';
import { rangePiano, resultHTML } from '../public/results.js';
import { timelineHarness } from './helpers/timeline-harness.mjs';
test('Unmatched or unassessed alignment retains old time and display, valid lines can move', () => {
    const old = [
        { text: '一', start: 1, end: 2, matched: true },
        { text: '二', start: 3, end: 4 },
        { text: '三', start: 5, end: 6 },
    ];
    const r = preserveUncertainAlignment(old, [
        { text: '一', start: 10, end: 11, matched: false, confidence: 0.2 },
        { text: '二', start: 20, end: 21, confidence: null },
        { text: '三', start: 30, end: 31, confidence: 0.9 },
    ]);
    assert.deepEqual(
        r.map((c) => c.start),
        [1, 3, 30],
    );
    assert.equal(visibleCue(r[0]), true);
    assert.equal(r[0].matched, false);
    assert.equal(old[0].start, 1);
    assert.equal(preserveUncertainAlignment(old, []).length, 3);
});
test('Partial word alignment does not invent times for unmatched words', () => {
    const old = [
        {
            text: '未来',
            start: 1,
            end: 2,
            words: [{ surface: '未来', reading: 'みらい', start: 1, end: 2 }],
        },
    ];
    const r = preserveUncertainAlignment(old, [
        {
            text: '未来',
            start: 1.1,
            end: 2.1,
            confidence: 0.9,
            words: [{ surface: '未来', start: 8, end: 9, matched: false, confidence: 0.1 }],
        },
    ]);
    assert.equal(r[0].words[0].start, 1);
    assert.equal(r[0].start, 1);
});
test('Dialog compares data and controls, revert returns clean, file changes are tracked', () => {
    let data = { a: 1 };
    const field = { id: 'a', type: 'text', value: 'one', closest: () => null },
        dialog = { querySelectorAll: () => [field] };
    registerDialogState(dialog, () => data);
    markDialogClean(dialog);
    assert.equal(dialogChanged(dialog), false);
    field.value = 'two';
    assert.equal(dialogChanged(dialog), true);
    field.value = 'one';
    assert.equal(dialogChanged(dialog), false);
    data = { a: 2 };
    assert.equal(dialogChanged(dialog), true);
});
test('Lyric gap does not reset rotation without an explicit marker', () => {
    const cues = [
        { start: 0, end: 2 },
        { start: 4, end: 5 },
        { start: 5, end: 6 },
        { start: 6, end: 7 },
    ];
    assert.deepEqual(
        lyricSlots(cues, 3).map((x) => x?.index),
        [3, 1, 2],
    );
    assert.equal(lyricSlots(cues, 4)[0].index, 3);
    const continuous = Array.from({ length: 6 }, (_, i) => ({ start: i * 2, end: i * 2 + 2 }));
    assert.deepEqual(
        lyricSlots(continuous, 2.5).map((x) => x?.index),
        [3, 1, 2],
    );
});
test('Short uncertain voiced dropout bridges display only; silence and sustained pitch changes remain real', () => {
    const t = new PitchTracker();
    t.update({ midi: 60, rms: 0.1, confidence: 0.99 }, 60);
    const miss = t.update({ midi: null, rms: 0.1, confidence: 0.6 }, 60);
    assert.equal(miss.midi, null);
    assert.equal(miss.displayMidi, 60);
    assert.equal(miss.uncertain, true);
    assert.equal(t.update({ midi: null, rms: 0, confidence: 0 }, 60).displayMidi, null);
    t.reset();
    for (let i = 0; i < 3; i++) t.update({ midi: 61.4, rms: 0.1, confidence: 0.99 }, 60);
    assert.equal(t.last, 61.4);
});
test('Piano includes the song range beyond singer range with distinct markers', () => {
    const html = rangePiano([50, 65], [45, 104]);
    assert.ok(html.includes('data-midi="104"'));
    assert.ok(html.includes('song-range'));
    assert.ok(html.includes('in-range'));
    const invalid = resultHTML({ valid: false, message: '不足' }, [{ midi: 48 }, { midi: 72 }]);
    assert.ok(invalid.includes('曲の声域'));
});
test('Canvas scrubbing follows left hold without a playhead hit object', async () => {
    const h = timelineHarness();
    await h.ctx.openTimeline();
    const svg = h.$('timelineSvg');
    assert.ok(!svg.innerHTML.includes('timelineCursorGrab'));
    svg.onpointerdown({
        button: 0,
        target: { dataset: {}, closest: () => null },
        clientX: 45,
        clientY: 50,
        pointerId: 1,
    });
    svg.onpointermove({ buttons: 1, clientX: 135, clientY: 50 });
    svg.onpointerup({});
    assert.equal(h.ctx.previewTime(), 3);
    svg.onpointermove({ buttons: 0, clientX: 225, clientY: 50 });
    assert.equal(h.ctx.previewTime(), 3);
});
test('The main display has no legacy picker and the controller still has search and browsing', () => {
    const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
    const desk = fs.readFileSync(new URL('../public/desk.js', import.meta.url), 'utf8');
    assert.doesNotMatch(html, /selectionDesk|browsePanel|playConsole|PRIVATE SESSION/);
    assert.match(desk, /iconLabel\('search', t\('desk.title'\)\)/);
    assert.match(desk, /iconLabel\('artist', t\('desk.artist'\)\)/);
    assert.match(desk, /button\('genres'/);
    assert.match(desk, /button\('history'/);
    assert.doesNotMatch(html, /<p class="section-label">SONG<\/p>/);
});

test('Raw musical modulation remains detectable after score smoothing', () => {
    const notes = [{ start: 0, end: 4, midi: 60 }],
        frames = Array.from({ length: 100 }, (_, i) => ({
            t: i * 0.04,
            midi: 60 + 0.04 * Math.sin(2 * Math.PI * 6 * i * 0.04),
            rawMidi: 60 + 0.45 * Math.sin(2 * Math.PI * 6 * i * 0.04),
            target: 60,
            noteIndex: 0,
            rms: 0.1,
            confidence: 1,
        }));
    const r = evaluate(frames, notes);
    assert.ok(r.vibratos.length > 0);
    assert.ok(r.stability > 95);
    assert.deepEqual(r.songRange, [60, 60]);
});

test('Alignment adjusts measured time while retaining the composition and manual ruby', () => {
    const manual = { text: '未来', start: 1, end: 2, lane: 2, spaceBefore: true,
        spaceAfter: true, part: 'spade', readingManual: true,
        ruby: [{ text: '未来', reading: 'あした' }] };
    const interlude = { text: '', start: 2, end: 3, kind: 'interlude' };
    assert.equal(alignmentReadingHints(manual).words[0].reading_source, 'manual');
    assert.equal(alignmentReadingHints(manual).words[0].reading, 'あした');
    const result = preserveUncertainAlignment([manual, interlude], [
        { text: '未来', start: 1.1, end: 2.1, confidence: 0.9,
            ruby: [{ text: '未来', reading: 'みらい' }] },
        { text: '', start: 2.4, end: 3.4, matched: false },
    ]);
    assert.equal(result[0].start, 1.1);
    assert.equal(result[0].spaceBefore, true);
    assert.equal(result[0].spaceAfter, true);
    assert.equal(result[0].lane, 2);
    assert.equal(result[0].part, 'spade');
    assert.deepEqual(result[0].ruby, manual.ruby);
    assert.deepEqual(result[1], interlude);
});
