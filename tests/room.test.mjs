// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    sortedSongs,
    queueEntry,
    moveReservation,
    searchPresentation,
    captionFrame,
    KANA_ROWS,
} from '../public/room-model.js';
import { kanjiRuby } from '../public/ruby-parts.js';
import { rubyHTML } from '../public/model.js';
import { pitch, evaluate } from '../public/engine.js';
import { PitchTracker, captureSongTime, noteAt } from '../public/microphone.js';
test('Keyboard suggestions and submitted results are mutually exclusive', () => {
    assert.deepEqual(searchPresentation(true, ''), {
        showLibrary: false,
        showSide: true,
        sideTitle: 'おすすめ',
    });
    assert.equal(searchPresentation(true, 'あ').sideTitle, '検索結果');
    assert.deepEqual(searchPresentation(false, 'あ'), {
        showLibrary: true,
        showSide: false,
        sideTitle: '検索結果',
    });
    assert.equal(KANA_ROWS.length, 5);
    assert.ok(KANA_ROWS.every((r) => r.length === 10));
    assert.equal(KANA_ROWS.map((r) => r[0]).join(''), 'あいうえお');
});
test('Reservation instances keep independent keys and stable identity during reorder', () => {
    const a = queueEntry({ songId: 'same', key: 2 }),
        b = queueEntry({ songId: 'same', key: -3 }),
        priority = queueEntry({ songId: 'next', key: 99 }),
        queue = [a, b];
    assert.notEqual(a.id, b.id);
    queue.unshift(priority);
    assert.equal(queue[0].key, 6);
    assert.equal(moveReservation(queue, b.id, -1), true);
    assert.equal(queue[1].key, -3);
    assert.equal(moveReservation(queue, 'missing', -1), false);
    queue.splice(
        queue.findIndex((e) => e.id === a.id),
        1,
    );
    assert.deepEqual(
        queue.map((e) => e.songId),
        ['next', 'same'],
    );
});
test('Song sorting supports readings and new registration without mutating library', () => {
    const list = [
        { id: 'a', title: '海', titleReading: 'うみ' },
        { id: 'b', title: '明日', titleReading: 'あした' },
        { id: 'c', title: '空', titleReading: 'そら', createdAt: '2026-10-08' },
    ];
    assert.deepEqual(
        sortedSongs(list, 'kana').map((s) => s.id),
        ['b', 'a', 'c'],
    );
    assert.deepEqual(
        sortedSongs(list, 'new').map((s) => s.id),
        ['c', 'b', 'a'],
    );
    assert.equal(list[0].id, 'a');
});
test('Ruby is attached only to Kanji, leaving okurigana and kana unannotated', () => {
    assert.deepEqual(kanjiRuby('描いた', 'えがいた'), [
        { text: '描', reading: 'えが' },
        { text: 'いた', reading: '' },
    ]);
    assert.deepEqual(kanjiRuby('取り戻す', 'とりもどす'), [
        { text: '取', reading: 'と' },
        { text: 'り', reading: '' },
        { text: '戻', reading: 'もど' },
        { text: 'す', reading: '' },
    ]);
    assert.deepEqual(kanjiRuby('未来', 'あした'), [{ text: '未来', reading: 'あした' }]);
    assert.equal(rubyHTML({ text: 'かな', ruby: [{ text: 'かな', reading: 'かな' }] }), 'かな');
});
test('Lyrics fade in, hold and fade out; tail may continue after last cue without changing playback', () => {
    const cues = [
        { text: 'a', start: 1, end: 3 },
        { text: 'b', start: 5, end: 6 },
    ];
    assert.equal(captionFrame(cues, 0.9).cue, null);
    assert.equal(captionFrame(cues, 1).opacity, 0);
    assert.ok(captionFrame(cues, 1.1).opacity > 0);
    assert.equal(captionFrame(cues, 2).opacity, 1);
    assert.ok(captionFrame(cues, 3.1).opacity < 1);
    assert.equal(captionFrame(cues, 4).cue, null);
    assert.equal(captionFrame(cues, 10).cue, null);
});
test('YIN pitch holds fundamental across rates, harmonics, light noise and DC offset', () => {
    let seed = 9;
    const random = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 2 ** 32 - 0.5;
    };
    for (const rate of [44100, 48000])
        for (const hz of [82.41, 130.81, 220, 440, 880]) {
            const a = Float32Array.from({ length: 4096 }, (_, i) => {
                const phase = (i * 2 * Math.PI * hz) / rate;
                return (
                    0.06 + 0.16 * Math.sin(phase) + 0.12 * Math.sin(phase * 2) + random() * 0.016
                );
            });
            const p = pitch(a, rate);
            assert.ok(
                p.midi !== null && Math.abs(p.midi - (69 + 12 * Math.log2(hz / 440))) < 0.15,
                rate + ' / ' + hz + ' -> ' + p.midi,
            );
            assert.ok(p.confidence > 0.9);
        }
    const noise = Float32Array.from({ length: 4096 }, () => random() * 0.2);
    assert.equal(pitch(noise, 48000).midi, null);
});
test('Tracker rejects one-frame octave errors without snapping out-of-tune singing to guide', () => {
    const t = new PitchTracker(),
        p = (midi) => ({ midi, rms: 0.1, confidence: 0.99 });
    assert.equal(t.update(p(60), 60).midi, 60);
    assert.equal(t.update(p(72), 60).midi, null);
    assert.equal(t.update(p(60), 60).midi, 60);
    assert.equal(t.update(p(61.4), 60).rawMidi, 61.4);
    t.update(p(61.4), 60);
    assert.equal(t.update(p(61.4), 60).midi, 61.4);
    assert.equal(t.update(p(67), 67).midi, 67);
});
test('Capture timestamp subtracts input correction, analysis window, message age and output latency', () => {
    const t = captureSongTime(10, 5.04, 5, 4096, 48000, 120, 0.03);
    assert.ok(Math.abs(t - (10 - 0.04 - 4096 / 96000 - 0.12 - 0.03)) < 1e-10);
    assert.equal(
        noteAt(
            [
                { start: 0, end: 1 },
                { start: 2, end: 3 },
            ],
            1.5,
        ),
        -1,
    );
    assert.equal(
        noteAt(
            [
                { start: 0, end: 1 },
                { start: 2, end: 3 },
            ],
            2.5,
        ),
        1,
    );
});
test('Latency compensation improves boundary matching, and five-axis scores stay bounded', () => {
    const notes = Array.from({ length: 8 }, (_, i) => ({
        start: i * 0.5,
        end: (i + 1) * 0.5,
        midi: i % 2 ? 64 : 60,
    }));
    function frames(correct) {
        return Array.from({ length: 90 }, (_, i) => {
            const heard = i * 0.04,
                at = heard + 0.16 - (correct ? 0.16 : 0),
                v = notes[noteAt(notes, heard)]?.midi ?? null,
                n = notes[noteAt(notes, at)];
            return {
                t: at,
                midi: v,
                target: n?.midi ?? null,
                rms: 0.1 + 0.04 * Math.sin(i * 0.1),
                confidence: 0.99,
            };
        });
    }
    const good = evaluate(frames(true), notes),
        late = evaluate(frames(false), notes);
    assert.ok(good.accuracy > late.accuracy + 15);
    for (const k of ['score', 'accuracy', 'stability', 'expression', 'rhythm', 'vibratoLongTone'])
        assert.ok(good[k] === null || (good[k] >= 0 && good[k] <= 100));
    assert.equal(
        evaluate(
            frames(true).map((f) => ({ ...f, midi: null })),
            notes,
        ).valid,
        false,
    );
});

test('A move only swaps the confirmed pair of reservations, even for duplicate songs', () => {
    const a = queueEntry('song'),
        b = queueEntry('song'),
        c = queueEntry('song');
    const queue = [a, b, c];
    assert.equal(moveReservation(queue, b.id, 1, c.id), true);
    assert.equal(moveReservation(queue, a.id, 1, b.id), false);
    assert.deepEqual(queue, [a, c, b]);
    assert.equal(moveReservation(queue, c.id, 1, b.id), true);
    assert.deepEqual(queue, [a, b, c]);
});
