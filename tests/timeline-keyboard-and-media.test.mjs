// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { timelineHarness } from './helpers/timeline-harness.mjs';
import {
    noteFieldPresentation,
    typedPitch,
    zoomScroll,
    visualClock,
    resolveTimelineSource,
    timelineKeyAction,
} from '../public/timeline-preview-model.js';
test('MIDI audition toggles sound eligibility without starting playback', async () => {
    const h = timelineHarness();
    await h.ctx.openTimeline();
    h.$('timelineGuide').checked = true;
    h.$('timelineGuide').onchange();
    assert.equal(h.ctx.playing(), false);
    h.$('timelineGuide').checked = false;
    h.$('timelineGuide').onchange();
    assert.equal(h.ctx.playing(), false);
});
test('Space after volume or checkbox focus toggles playback without changing the control', async () => {
    const h = timelineHarness();
    await h.ctx.openTimeline();
    const volume = h.$('timelineGuideVolume');
    volume.tagName = 'INPUT';
    volume.type = 'range';
    volume.value = '.22';
    volume.closest = (s) => (s.startsWith('#') ? null : volume);
    let prevented = 0;
    const e = {
        key: ' ',
        code: 'Space',
        target: volume,
        preventDefault() {
            prevented++;
        },
        stopPropagation() {},
    };
    await h.ctx.handleTimelineKey(e);
    assert.equal(h.ctx.playing(), true);
    assert.equal(volume.value, '.22');
    await h.ctx.handleTimelineKey(e);
    assert.equal(h.ctx.playing(), false);
    assert.equal(prevented, 2);
});
test('Text fields keep input shortcuts; non-text controls do not consume space/arrows/Enter', () => {
    const target = (type, tag = 'INPUT') => ({
        tagName: tag,
        type,
        closest(s) {
            return s.startsWith('input,') ? this : type === 'range' ? this : null;
        },
    });
    assert.equal(timelineKeyAction({ target: target('text'), key: ' ', code: 'Space' }), 'input');
    assert.equal(timelineKeyAction({ target: target('number'), key: 'ArrowUp' }), 'input');
    assert.equal(timelineKeyAction({ target: target('range'), key: 'ArrowLeft' }), 'ArrowLeft');
    assert.equal(timelineKeyAction({ target: target('range'), key: 'Enter' }), 'block');
    assert.equal(
        timelineKeyAction({ target: target('checkbox'), key: ' ', code: 'Space' }),
        'play',
    );
});
test('Playhead follows left drag while preserving selection; hover does not seek', async () => {
    const h = timelineHarness();
    await h.ctx.openTimeline();
    h.ctx.choose('note', 0);
    const svg = h.$('timelineSvg');
    svg.onpointerdown({
        button: 0,
        target: { dataset: {}, closest: () => null },
        clientX: 90,
        clientY: 40,
        pointerId: 1,
    });
    svg.onpointermove({ buttons: 1, clientX: 225, clientY: 40 });
    svg.onpointerup({});
    assert.equal(h.ctx.previewTime(), 5);
    svg.onpointermove({ buttons: 0, clientX: 360, clientY: 40 });
    assert.equal(h.ctx.previewTime(), 5);
    assert.equal(h.$('timelineNoteLyric').value, 'あ');
});
test('Context split/add position comes from the pointer, not the playback clock', async () => {
    const h = timelineHarness();
    await h.ctx.openTimeline();
    h.ctx.seek(1);
    let at;
    h.ctx.showContext = (_, t) => (at = t);
    h.$('timelineSvg').oncontextmenu({
        preventDefault() {},
        clientX: 225,
        clientY: 110,
        target: { closest: () => null },
    });
    assert.equal(at, 5);
    assert.equal(h.ctx.previewTime(), 1);
});
test('Zoom anchors the playhead at the same viewport pixel', async () => {
    assert.equal(zoomScroll(5, 45, 90, 50, 700), 275);
    const h = timelineHarness();
    await h.ctx.openTimeline();
    h.ctx.seek(5);
    h.$('timelineViewport').scrollLeft = 50;
    h.$('timelineViewport').clientWidth = 700;
    h.$('timelineZoom').value = 90;
    h.$('timelineZoom').oninput();
    assert.equal(h.$('timelineViewport').scrollLeft, 275);
});
test('No-lyric MIDI field edits pitch without writing a fake lyric; real lyrics show a separate pitch field', async () => {
    const h = timelineHarness();
    h.ctx.configureTimeline({
        notes: () => [{ start: 0, end: 1, midi: 60 }],
        cues: () => [],
        source: async () => {
            throw Error('none');
        },
        apply: (n) => (h.result = n),
    });
    await h.ctx.openTimeline();
    h.ctx.choose('note', 0);
    assert.equal(h.$('timelineLyricHeading').textContent, 'MIDI音高');
    assert.equal(h.$('timelinePitchLabel').hidden, true);
    h.$('timelineNoteLyric').value = '64';
    h.$('timelineNoteLyric').oninput({});
    h.$('timelineNoteLyric').onblur();
    h.$('timelineApply').onclick();
    assert.equal(h.result[0].midi, 64);
    assert.equal(h.result[0].lyric, undefined);
    const p = noteFieldPresentation('note', { midi: 60, lyric: 'あ' });
    assert.equal(p.label, '音符の歌詞');
    assert.equal(p.showPitch, true);
    assert.equal(noteFieldPresentation('cue', { text: '歌詞' }).showPitch, false);
    assert.equal(noteFieldPresentation('note', {}).showMain, false);
    assert.equal(typedPitch(''), null);
});
test('Waveform and playback source can independently resolve generated/saved vocals', async () => {
    const c = {
        source: async () => ({ type: 'file', url: '/media/lyrics.wav' }),
        playback: async () => ({ type: 'file', url: '/media/music.wav' }),
        vocals: () => '/media/vocals.wav',
    };
    assert.equal((await resolveTimelineSource(c, 'analysis')).url, '/media/lyrics.wav');
    assert.equal((await resolveTimelineSource(c, 'accompaniment')).url, '/media/music.wav');
    assert.equal((await resolveTimelineSource(c, 'vocals')).url, '/media/vocals.wav');
    await assert.rejects(resolveTimelineSource({ ...c, vocals: () => null }, 'vocals'), /分離/);
    await assert.rejects(
        resolveTimelineSource(
            { ...c, vocals: () => ({ type: 'file', url: 'https://example.invalid/x' }) },
            'vocals',
        ),
        /ローカル/,
    );
});
test('MV follows playback offsets, holds before its start and clamps its end', () => {
    assert.deepEqual(visualClock(5, 2, 30), { time: 7, play: true });
    assert.deepEqual(visualClock(0, -2, 30), { time: 0, play: false });
    assert.equal(visualClock(35, 0, 30).play, false);
    assert.equal(visualClock(35, 0, 30, true).time, 5);
});
test('Preview switches waveform and audio independently to vocals while MV stays synchronized', async () => {
    const h = timelineHarness(),
        audio = h.$('timelineAudio'),
        video = h.$('timelineMV'),
        fetched = [];
    Object.assign(audio, {
        paused: true,
        duration: 20,
        playbackRate: 1,
        pause() {
            this.paused = true;
        },
        async play() {
            this.paused = false;
        },
        load() {},
    });
    Object.assign(video, {
        readyState: 1,
        duration: 30,
        currentTime: 0,
        paused: true,
        pause() {
            this.paused = true;
        },
        async play() {
            this.paused = false;
        },
        load() {},
    });
    h.ctx.AudioContext = function () {
        return {
            state: 'running',
            resume: async () => {},
            async decodeAudioData(bytes) {
                return {
                    duration: new Uint8Array(bytes)[0] === 2 ? 12 : 20,
                    getChannelData: () => new Float32Array([0, 0.5, 1]),
                };
            },
        };
    };
    h.ctx.fetch = async (url) => {
        fetched.push(url);
        return {
            ok: true,
            headers: { get: () => 1 },
            arrayBuffer: async () => new Uint8Array([url.includes('vocals') ? 2 : 1]).buffer,
        };
    };
    h.ctx.configureTimeline({
        notes: () => [{ start: 0, end: 1, midi: 60 }],
        cues: () => [],
        source: async () => ({ type: 'file', url: '/media/lyrics.wav' }),
        playback: async () => ({ type: 'file', url: '/media/movie.mp4' }),
        vocals: () => '/media/vocals.wav',
        visual: async (resolve) => ({ url: (await resolve()).url, offset: 2, loop: false }),
        apply() {},
    });
    await h.ctx.openTimeline();
    assert.equal(audio.src, '/media/lyrics.wav');
    assert.equal(video.src, '/media/movie.mp4');
    h.$('timelineWaveSource').value = 'vocals';
    await h.$('timelineWaveSource').onchange();
    assert.equal(fetched.at(-1), '/media/vocals.wav');
    assert.equal(audio.src, '/media/lyrics.wav');
    audio.currentTime = 5;
    audio.paused = false;
    h.ctx.syncPreviewVisual(5, true);
    assert.equal(video.currentTime, 7);
    assert.equal(video.paused, false);
    h.$('timelinePlaybackSource').value = 'vocals';
    await h.$('timelinePlaybackSource').onchange();
    assert.equal(audio.src, '/media/vocals.wav');
    assert.equal(audio.currentTime, 5);
    assert.equal(audio.paused, false);
    audio.paused = true;
    h.ctx.syncPreviewVisual(5);
    assert.equal(video.paused, true);
});
test('UI removes the redundant play button and keeps tempo in the MIDI tools row', () => {
    const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
    assert.ok(!html.includes('id="timelinePlay"'));
    assert.ok(!html.includes('MIDI試聴（ONで再生）'));
    assert.ok(html.includes('id="timelineMV"'));
    assert.match(
        html,
        /<div\s+class="timeline-import-tools"\s*>\s*<button\s+id="timelineTempoOpen"/,
    );
});
test('Closing preview cancels delayed source attachment and delayed playback', async () => {
    const h = timelineHarness();
    let resolve;
    h.ctx.configureTimeline({
        notes: () => [],
        cues: () => [],
        source: () => new Promise((r) => (resolve = r)),
        apply() {},
    });
    const opening = h.ctx.openTimeline();
    h.ctx.close();
    resolve({ type: 'file', url: '/media/late.wav' });
    await opening;
    assert.notEqual(h.$('timelineAudio').src, '/media/late.wav');
    assert.equal(h.ctx.playing(), false);
    const g = timelineHarness();
    await g.ctx.openTimeline();
    const playing = g.ctx.togglePreview();
    g.ctx.close();
    await playing;
    assert.equal(g.ctx.playing(), false);
});
