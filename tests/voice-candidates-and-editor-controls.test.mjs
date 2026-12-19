// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { closestPitch, pitch, evaluate } from '../public/engine.js';
import { recognizedNotes, melodyCenter } from '../public/timeline-model.js';
import { songStatus, needsLocalEdit } from '../public/song-status.js';
import { editCaptionReading } from '../public/caption-reading-editor.js';
import { timelineHarness } from './helpers/timeline-harness.mjs';
test('Each microphone selects one credible candidate nearest the guide, ignores weak candidates', () => {
    const a = [
        { midi: 60, confidence: 0.98 },
        { midi: 64, confidence: 0.9 },
        { midi: 62, confidence: 0.2 },
    ];
    assert.equal(closestPitch(a, 63).midi, 64);
    assert.equal(closestPitch(a, 60).midi, 60);
    assert.equal(closestPitch(a, null).midi, 60);
    assert.equal(a.length, 3);
    const sr = 48000,
        signal = Float32Array.from(
            { length: 4096 },
            (_, i) => 0.2 * Math.sin((i * 2 * Math.PI * 261.626) / sr),
        );
    const p = pitch(signal, sr, 0.01, 60);
    assert.ok(Math.abs(p.midi - 60) < 0.2);
    assert.equal(typeof p.midi, 'number');
});
test('No recognized notes in rests and pitch transitions never overlap in time', () => {
    const bars = recognizedNotes(
        [
            { t: 0, midi: 60, target: null, noteIndex: -1 },
            { t: 1, midi: 60, target: 60, noteIndex: 0 },
            { t: 1.02, midi: 62, target: 60, noteIndex: 0 },
        ],
        0,
    );
    assert.equal(bars.length, 2);
    assert.ok(bars[0].end <= bars[1].start);
    assert.equal(bars[0].start, 1);
});
test('Scoring excludes frames outside reference notes even if old frames contain a target', () => {
    const rest = Array.from({ length: 20 }, (_, i) => ({
        t: 2 + i * 0.02,
        midi: 60,
        target: 60,
        confidence: 1,
    }));
    assert.equal(evaluate(rest, [{ start: 0, end: 1, midi: 60 }]).valid, false);
});
test('Legacy URL songs require editing; local capability badges describe registered content', () => {
    assert.equal(needsLocalEdit({ type: 'youtube', videoId: 'id' }), true);
    assert.equal(needsLocalEdit({ type: 'file', url: '/media/a.wav' }), false);
    const badges = songStatus({
        type: 'file',
        url: '/media/a.wav',
        cues: [{ text: '歌詞' }],
        notes: [{}],
        visual: { type: 'file', url: '/media/mv.mp4' },
    });
    assert.deepEqual(
        badges.map((x) => x.label),
        ['字幕対応', '採点対応', '背景読み込み済み'],
    );
    assert.equal(songStatus({ type: 'niconico' })[0].warning, true);
});
test('Manual ruby does not retain conflicting word readings and persists its manual marker', () => {
    const c = {
        text: '未来',
        start: 0,
        end: 1,
        ruby: [{ text: '未来', reading: 'みらい' }],
        words: [{ surface: '違う', reading: 'ちがう', start: 0, end: 1 }],
    };
    const r = editCaptionReading(c, 'ruby', 0, 0, 'あした');
    assert.equal(r.ruby[0].reading, 'あした');
    assert.equal(r.words, undefined);
    assert.equal(r.readingManual, true);
    assert.equal(c.words.length, 1);
});
test('Melody restoration uses a dragged interval and supports cancellation', async () => {
    const h = timelineHarness();
    await h.ctx.openTimeline();
    h.$('timelineRestoreMode').onclick();
    h.$('timelineSvg').onpointerdown({
        button: 0,
        target: { dataset: {}, closest: () => null },
        clientX: 90,
        clientY: 180,
        pointerId: 1,
    });
    h.$('timelineSvg').onpointermove({ buttons: 1, clientX: 135, clientY: 180 });
    h.$('timelineSvg').onpointerup({});
    assert.equal(h.$('timelineRestoreStart').value, '2.000');
    assert.equal(h.$('timelineRestoreEnd').value, '3.000');
    h.$('timelineRestore').onclick();
    assert.equal(h.$('timelineRestoreSelection').hidden, true);
    h.$('timelineRestoreMode').onclick();
    h.$('timelineRestoreCancel').onclick();
    assert.equal(h.$('timelineRestoreSelection').hidden, true);
});
test('Sync and tap are modal menus, zoom follows transport and tablet settings replaces fullscreen', () => {
    const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
    assert.ok(html.indexOf('id="timelineAudio"') < html.indexOf('id="timelineZoom"'));
    assert.ok(html.includes('<dialog id="timelineSyncDialog"'));
    assert.ok(html.includes('<dialog id="timelineTapDialog"'));
    assert.ok(!html.includes('id="touchFull"'));
    const desk = fs.readFileSync(new URL('../public/desk.js', import.meta.url), 'utf8');
    assert.match(desk, /href="\/\?touch=studio"/);
    assert.ok(!html.includes('id="touchSettings"'));
    const js = fs.readFileSync(new URL('../public/timeline.js', import.meta.url), 'utf8');
    assert.match(js, /addEventListener\('focusout',\s*readingOut\)/);
    assert.ok(
        !fs
            .readFileSync(new URL('../public/player.js', import.meta.url), 'utf8')
            .includes('for(let i=m.frames.length-1;'),
    );
});

test('Melody center follows the current or incoming reference smoothly, not past notes', () => {
    const notes = [
        { start: 0, end: 1, midi: 60 },
        { start: 2, end: 4, midi: 72 },
    ];
    assert.equal(melodyCenter(notes, 2, 0, undefined), 72);
    const value = melodyCenter(notes, 2, 0, 60, 16);
    assert.ok(value > 60 && value < 72);
    let center = 60;
    for (let i = 0; i < 40; i++) center = melodyCenter(notes, 2, 0, center, 16);
    assert.ok(center > 71);
    assert.equal(melodyCenter([], 5, 0, center), center);
});
