// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    bgmTracks,
    pitchColor,
    introductionBeforeAudio,
    shiftScore,
    combineResults,
} from '../public/performance-model.js';
import { resultAxes, rangePiano } from '../public/results.js';
test('BGM settings are independent, retain saved names and support explicit removal', () => {
    const s = {
        standbyBgm: '/media/old.mp3',
        resultBgm: '/media/result.mp3',
        standbyBgms: [
            { url: '/media/one.mp3', name: '一曲目' },
            { url: '/media/two.mp3', name: '二曲目' },
        ],
    };
    assert.equal(bgmTracks(s, 'standby').length, 2);
    assert.equal(bgmTracks(s, 'result')[0].url, '/media/result.mp3');
    assert.deepEqual(bgmTracks({ ...s, standbyBgms: [] }, 'standby'), []);
    assert.deepEqual(bgmTracks({ ...s, resultBgm: '' }, 'result'), []);
    assert.equal(bgmTracks({ standbyBgm: '/media/%broken' }, 'standby')[0].name, '%broken');
});
test('Early lyrics use pre-roll without moving lyric timing', () => {
    assert.equal(introductionBeforeAudio([{ start: 1 }]), true);
    assert.equal(introductionBeforeAudio([{ start: 10 }]), false);
    assert.equal(introductionBeforeAudio([{ start: 1, kind: 'interlude' }, { start: 20 }]), false);
});
test('Score shifts preserve parts and do not mutate source on rejected shift', () => {
    const song = { notes: [{ start: 1, end: 2, midi: 60, part: 'heart' }] };
    assert.equal(shiftScore(song, 0.1).notes[0].part, 'heart');
    assert.equal(song.notes[0].start, 1);
    assert.throws(() => shiftScore(song, -2));
    assert.equal(song.notes[0].start, 1);
});
test('Mismatch colors stay in each microphone palette and become darker with error', () => {
    for (let i = 0; i < 4; i++) {
        const values = [0, 1, 3]
            .map((e) => pitchColor(i, e))
            .map((c) =>
                c
                    .slice(1)
                    .match(/../g)
                    .reduce((a, b) => a + parseInt(b, 16), 0),
            );
        assert.ok(values[0] > values[1] && values[1] > values[2]);
    }
});
test('Results keep the unmeasured technique axis and highlight vocal range on piano', () => {
    assert.equal(resultAxes({ longTone: null, technique: null }).length, 5);
    assert.equal(resultAxes({ longTone: null, technique: null })[4][1], null);
    assert.equal(resultAxes({ longTone: 80 }).length, 5);
    const html = rangePiano([60, 62]);
    assert.match(html, /data-midi="60"[^>]*in-range/);
    assert.doesNotMatch(html, /data-midi="63"[^>]*in-range/);
});
test('Combined results average only valid microphones and retain union range', () => {
    const r = combineResults([
        { result: { valid: true, score: 90, range: [60, 72], comment: 'a' } },
        { result: { valid: false } },
        { result: { valid: true, score: 80, range: [48, 65], comment: 'b' } },
    ]);
    assert.equal(r.score, 85);
    assert.deepEqual(r.range, [48, 72]);
    assert.equal(r.longTone, null);
});
