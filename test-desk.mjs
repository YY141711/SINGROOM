// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { layout, nextLetters, recentSongs, searchRows } from './public/desk-model.js';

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

import { initialMelodyVolume } from './public/guide-model.js';
test('A singer can request MIDI without enabling guide vocals', () => {
    const song = { notes: [{midi:60}], guideVocal:{url:'voice.wav'} };
    assert.equal(initialMelodyVolume(song,{ guide:false }, {}, true),0.18);
    assert.equal(initialMelodyVolume(song,{ guide:false }, {}, false),0);
    assert.equal(initialMelodyVolume(song,{ guide:false }, {melodyVolume:0}, true),0);
});
