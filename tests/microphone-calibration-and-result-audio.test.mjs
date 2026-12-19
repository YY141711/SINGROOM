// SPDX-License-Identifier: GPL-3.0-only
import { selectOutput } from '../public/user-errors.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from './helpers/editor-vm.mjs';
import {
    activeMicrophones,
    recordMicActivity,
    VoiceLatencyTrial,
    latencyEstimate,
} from '../public/mic-latency-model.js';
import { bgmTracks } from '../public/performance-model.js';
import { moveTimelineItems } from '../public/timeline-edit-model.js';
test('Voice timing accepts arbitrary sound, ignores early/sustained sounds, estimates robust median group', () => {
    const trial = new VoiceLatencyTrial(10, 0.02);
    trial.frame(9.5, 0.001);
    trial.frame(10.18, 0.1);
    assert.ok(Math.abs(trial.result - 180) < 0.001);
    const held = new VoiceLatencyTrial(10, 0.02);
    held.frame(9, 0.001);
    held.frame(9.9, 0.1);
    held.frame(10.2, 0.1);
    assert.equal(held.result, null);
    held.frame(10.3, 0.001);
    held.frame(10.4, 0.1);
    assert.ok(Math.abs(held.result - 400) < 0.001);
    assert.equal(latencyEstimate([180, 190, 170, 200, 1200, 180]), 180);
    assert.equal(latencyEstimate([NaN, 100, 150]), null);
});
test('Inactive microphones retain at least one and remain active after silence without relying on pitch; results omit never-used inputs', () => {
    const m = [0, 1, 2].map((index) => ({ index, lastSound: -Infinity, hadSound: false }));
    assert.deepEqual(activeMicrophones(m, 0), [m[0]]);
    recordMicActivity(m[1], 0.1, 5, 0.015);
    assert.deepEqual(activeMicrophones(m, 6), [m[1]]);
    assert.deepEqual(activeMicrophones(m, 8), [m[1]]);
    recordMicActivity(m[2], 0.001, 8, 0.015);
    assert.deepEqual(activeMicrophones(m, 0, true), [m[1]]);
    recordMicActivity(m[2], 0.1, 9);
    assert.deepEqual(activeMicrophones(m, 9), [m[1], m[2]]);
});
test('Band interior moves selected notes and hierarchical captions, clamps at zero, leaves others untouched', () => {
    const state = {
        notes: [
            { start: 1, end: 2, midi: 60 },
            { start: 5, end: 6, midi: 64 },
        ],
        cues: [
            {
                start: 2,
                end: 4,
                text: '未来',
                displayAt: 1,
                words: [
                    {
                        surface: '未来',
                        start: 2.1,
                        end: 3,
                        mora: [{ text: 'み', start: 2.1, end: 2.5 }],
                    },
                ],
            },
        ],
    };
    const moved = moveTimelineItems(
        state,
        [
            { kind: 'note', index: 0 },
            { kind: 'cue', index: 0 },
        ],
        -3,
    );
    assert.equal(moved.notes[0].start, 0);
    assert.equal(moved.notes[1].start, 5);
    assert.equal(moved.cues[0].start, 1);
    assert.equal(moved.cues[0].words[0].start, 1.1);
    assert.equal(moved.cues[0].displayAt, 0);
    assert.equal(state.notes[0].start, 1);
});
test('Every result BGM entry resets position, stale asynchronous sink selection cannot start playback', async () => {
    const source = fs.readFileSync(new URL('../public/player.js', import.meta.url), 'utf8');
    const method = source.slice(
        source.indexOf(' async playBgm('),
        source.indexOf(' async resultWait('),
    );
    const obj = vm.runInNewContext('new (class {' + method + '})()', {
        selectOutput,
        toast() {},
        bgmTracks,
        db: { settings: { resultBgm: '/music.wav', bgmVolume: 0.25 } },
    });
    let plays = 0;
    obj.phase = 'results';
    obj.bgm = {
        currentTime: 42,
        getAttribute: () => '/music.wav',
        play: () => {
            plays++;
            return Promise.resolve();
        },
        pause() {},
    };
    await obj.playBgm('result');
    assert.equal(obj.bgm.currentTime, 0);
    obj.bgm.currentTime = 15;
    await obj.playBgm('result');
    assert.equal(obj.bgm.currentTime, 0);
    assert.equal(plays, 2);
    let resolve;
    obj.bgm.setSinkId = () => new Promise((r) => (resolve = r));
    const pending = obj.playBgm('result');
    obj.phase = 'playing';
    resolve();
    await pending;
    assert.equal(plays, 2);
});
