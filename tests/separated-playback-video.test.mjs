// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { visualForPlayback, restoreSeparatedVideo } from '../public/editor-media.js';
test('separated playback retains original video without mutating sources', () => {
    const source = { type: 'file', url: '/media/original.mp4', sourceName: 'MV.mp4' },
        inst = { type: 'file', url: '/media/inst.wav' },
        v = { type: 'same', offset: 0.3 };
    assert.deepEqual(visualForPlayback(v, source, inst), {
        type: 'file',
        url: source.url,
        name: 'MV.mp4',
        offset: 0.3,
    });
    assert.equal(v.type, 'same');
    assert.equal(source.url, '/media/original.mp4');
    assert.deepEqual(visualForPlayback(v, source, source), v);
});
test('explicit video/background and audio-only sources remain unchanged', () => {
    for (const v of [
        { type: 'file', url: '/media/other.webm', offset: 2 },
        { type: 'background', offset: 0 },
    ])
        assert.deepEqual(
            visualForPlayback(v, { type: 'file', url: '/media/a.mp4' }, { url: '/media/inst.wav' }),
            v,
        );
    const v = { type: 'same', offset: 0 };
    assert.deepEqual(
        visualForPlayback(v, { type: 'file', url: '/media/a.mp3' }, { url: '/media/inst.wav' }),
        v,
    );
});
test('old separated songs recover saved local video only and retain guide/analysis', () => {
    const song = {
        type: 'file',
        url: '/media/inst.wav',
        instrumentalSource: { url: '/media/inst.wav' },
        analysisSource: { type: 'file', url: '/media/a.mp4' },
        guideVocal: { url: '/media/vocals.wav' },
        visual: { type: 'same', offset: 1 },
    };
    const r = restoreSeparatedVideo(song);
    assert.equal(r.visual.url, '/media/a.mp4');
    assert.equal(r.visual.offset, 1);
    assert.deepEqual(r.guideVocal, song.guideVocal);
    assert.deepEqual(r.analysisSource, song.analysisSource);
    assert.equal(song.visual.type, 'same');
    assert.deepEqual(restoreSeparatedVideo({ ...song, url: '/media/new.wav' }), {
        ...song,
        url: '/media/new.wav',
    });
    assert.equal(
        restoreSeparatedVideo({
            ...song,
            analysisSource: { type: 'file', url: 'https://example.com/a.mp4' },
        }).visual.type,
        'same',
    );
    assert.equal(
        restoreSeparatedVideo({ ...song, visual: { type: 'background' } }).visual.type,
        'background',
    );
});
