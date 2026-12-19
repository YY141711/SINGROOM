// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { layout, nextLetters, recentSongs, searchRows } from '../public/desk-model.js';

test('Keyboard never shrinks below 44px to display a second column', () => {
    assert.equal(layout(888,294),'split');
    assert.equal(layout(887,294),'keys');
    assert.equal(layout(594,294),'keys');
    assert.equal(layout(593,700),'native');
    assert.equal(layout(1200,293),'native');
});
const db = {
    songs:[
        {id:'1',title:'夏',titleReading:'なつ',artist:'空',artistReading:'そら',tags:['昼']},
        {id:'2',title:'凪',titleReading:'なぎ',artist:'空',artistReading:'そら',tags:['夜']},
    ],
    history:[{songId:'2'},{songId:'removed'},{songId:'2'},{songId:'1'}],
};
test('Kana hints include unvoiced key for voiced continuation', () => {
    const songs=searchRows(db,{field:'title',query:'ナ',order:'popular'});
    assert.equal(songs[0].id,'2');
    assert.deepEqual(nextLetters(songs,'な','title'),new Set(['つ','き']));
});
test('Artist count respects active filter, history excludes duplicates and deleted songs', () => {
    assert.equal(searchRows(db,{field:'artist',query:'ソラ',tag:'夜'})[0].count,1);
    assert.deepEqual(recentSongs(db).map(s=>s.id),['2','1']);
});

import { initialMelodyVolume } from '../public/guide-model.js';
test('A singer can request MIDI without enabling guide vocals', () => {
    const song = { notes: [{midi:60}], guideVocal:{url:'voice.wav'} };
    assert.equal(initialMelodyVolume(song,{ guide:false }, {}, true),0.18);
    assert.equal(initialMelodyVolume(song,{ guide:false }, {}, false),0);
    assert.equal(initialMelodyVolume(song,{ guide:false }, {melodyVolume:0}, true),0);
});

import { stageResults, takeResults } from '../public/stage-view.js';

test('Late AI results keep the source shown on TV and match microphones by ID', () => {
    const done = mic => ({ mic, state: 'done', result: { valid: true, score: 80 + mic } });
    const entry = {
        results: [1, 2, 3, 4].map(mic => ({ mic })),
        aiResults: [done(3), done(1), done(5), { ...done(2), state: 'pending' },
            { ...done(4), result: { valid: false, score: 71 } }],
    };
    assert.deepEqual(takeResults(entry, 'normal'), entry.results);
    assert.deepEqual(takeResults(entry, 'ai'), [done(1), done(3)]);
    assert.deepEqual(takeResults(null, 'ai'), []);
});

test('Insufficient takes show an escaped reason without a numeric score', () => {
    const html = stageResults({ title: '<song>', artist: 'A' }, 'normal', [
        { mic: 2, result: { valid: false, score: 0, message: '<reason>' } },
    ], 0);
    assert.match(html, /&lt;song&gt;/);
    assert.match(html, /&lt;reason&gt;/);
    assert.doesNotMatch(html, /data-score/);
});

import { changedSettings, conflictingSettings, keepRemote } from '../public/studio-changes.js';

test('A studio draft only sends changed fields, including newly selected devices', () => {
    const original = { volume: 0.7, micLatency: [10, 20], gate: 0.05 };
    const patch = changedSettings(original, { ...structuredClone(original), gate: 0.02, output: 'B' });
    assert.deepEqual(patch, { gate: 0.02, output: 'B' });
    assert.deepEqual(conflictingSettings(original, { ...original, volume: 0.2, gate: 0.02 }, patch), []);
    assert.deepEqual(conflictingSettings(original, { ...original, output: 'A' }, patch), ['output']);
});

test('Concurrent track replacement and gain change never mix two BGM sources', () => {
    const base = { resultBgm: 'A', resultBgmName: 'one', resultTrackVolume: 1 };
    const patch = changedSettings(base, { ...base, resultTrackVolume: 0.5, language: 'en' });
    assert.equal(patch.resultBgm, 'A');
    const conflicts = conflictingSettings(base, { ...base, resultBgm: 'B' }, patch);
    assert.deepEqual(conflicts, ['resultBgm']);
    assert.deepEqual(keepRemote(patch, conflicts), { language: 'en' });
});
