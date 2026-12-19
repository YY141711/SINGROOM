// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normalizeUsers, userHistory, userRange, recommendations } from '../public/users-model.js';
import { lyricSlots } from '../public/rolling-lyrics.js';
import { queueEntry } from '../public/room-model.js';
import { shiftTiming } from '../public/alignment-model.js';
import { roomService } from '../room-service.mjs';
import { retimeNotes, recognizedNotes } from '../public/timeline-model.js';
import { historyCounts, rankedSongs } from '../public/ranking-model.js';
import { parseUST } from '../public/engine.js';
import vm from './helpers/editor-vm.mjs';
test('UST keeps entered lyrics and tempo changes; BPM correction preserves their ratio', () => {
    const track = parseUST(
        new TextEncoder().encode(
            '[#SETTING]\nTempo=120\n[#0000]\nLength=480\nLyric=あ\nNoteNum=60\n[#0001]\nLength=480\nTempo=60\nLyric=い\nNoteNum=62',
        ).buffer,
    )[0];
    assert.equal(track.notes[1].lyric, 'い');
    const ns = retimeNotes(track.notes, 120, 100, 0, 0.2);
    assert.equal(ns[0].end, 0.8);
    assert.equal(ns[1].tempo, 50);
    assert.equal(ns[1].lyric, 'い');
    assert.equal(track.notes[1].start, 0.5);
    assert.throws(() => retimeNotes(track.notes, 120, 0));
    assert.throws(() => retimeNotes(track.notes, 120, 120, 0, -1));
});
test('Sung pitch forms note bars without changing scoring frames', () => {
    const f = [
        { t: 1, midi: 60.1, target: 60, noteIndex: 0 },
        { t: 1.04, midi: 60.2, target: 60, noteIndex: 0 },
        { t: 1.08, midi: 62, target: 60, noteIndex: 0 },
        { t: 2, midi: 62, target: 62, noteIndex: 1 },
    ];
    const bars = recognizedNotes(f, 0);
    assert.equal(bars.length, 3);
    assert.equal(bars[0].midi, 60);
    assert.equal(bars[0].matched, true);
    assert.equal(bars[1].matched, false);
    assert.equal(f[0].midi, 60.1);
});
test('Rankings count repeated performances and retain totals independently of history', () => {
    const counts = historyCounts([{ songId: 'a' }, { songId: 'a' }, { songId: 'b' }]);
    assert.deepEqual(counts, { a: 2, b: 1 });
    const rank = rankedSongs({
        songs: [
            { id: 'a', title: 'A' },
            { id: 'b', title: 'B' },
        ],
        history: [],
        playCounts: counts,
    });
    assert.equal(rank[0].count, 2);
    assert.equal(rank[0].song.id, 'a');
});
test('Result pause keeps remaining time and resume restores only the remaining duration', async () => {
    let now = 0,
        nextId = 0;
    const timers = new Map(),
        hint = {};
    const ctx = {
        console,
        db: { settings: {} },
        $: () => hint,
        performance: { now: () => now },
        setTimeout: (f, ms) => {
            timers.set(++nextId, { f, ms });
            return nextId;
        },
        clearTimeout: (id) => timers.delete(id),
    };
    vm.createContext(ctx);
    const source = fs
        .readFileSync(new URL('../public/player.js', import.meta.url), 'utf8')
        .replace(/^import[\s\S]*?;\r?\n/gm, '')
        .replace(/^export \{[\s\S]*? from .*;\r?\n/gm, '')
        .replaceAll('export ', '');
    vm.runInContext(source + '\nglobalThis.TestPlayer=Player;', ctx);
    const p = Object.create(ctx.TestPlayer.prototype);
    Object.assign(p, { serial: 1, phase: 'results', publish() {} });
    const waiting = p.resultWait(30, 1);
    now = 10000;
    await p.command('pause');
    assert.equal(timers.size, 0);
    assert.equal(p.resultRemaining, 20000);
    now = 60000;
    await p.command('pause');
    assert.equal([...timers.values()][0].ms, 20000);
    [...timers.values()][0].f();
    assert.equal(await waiting, true);
});
test('Guest is unique and keeps preferences; histories remain user scoped', () => {
    const users = normalizeUsers([
        { id: 'guest', name: 'changed', icon: '/media/icon.png', settings: { guide: true } },
        { id: 'u', name: 'U' },
    ]);
    assert.equal(users[0].name, 'ゲスト');
    assert.equal(users[0].settings.guide, true);
    assert.equal(users.length, 2);
    const h = [
        { songId: 'a' },
        { songId: 'b', userId: 'u', results: [{ result: { valid: true, range: [50, 72] } }] },
    ];
    assert.equal(userHistory(h, 'guest').length, 1);
    assert.deepEqual(userRange(userHistory(h, 'u')), [50, 72]);
    assert.equal(userRange([]), null);
});
test('Reservations retain independent user, guide and key', () => {
    const e = queueEntry({ songId: 'x', key: 3, userId: 'u', guide: true });
    assert.equal(e.userId, 'u');
    assert.equal(e.guide, true);
    assert.equal(e.key, 3);
    assert.equal(queueEntry('x').userId, 'guest');
});
test('Recommendations favor artists from selected history', () => {
    const songs = [
        { id: 'a', artist: 'A', genre: 'pop' },
        { id: 'b', artist: 'B', genre: 'rock' },
        { id: 'c', artist: 'A', genre: 'pop' },
    ];
    assert.equal(recommendations(songs, [{ songId: 'a' }])[0].id, 'c');
});
test('Three lyric slots replace in order and preserve future lines during rests', () => {
    const cues = Array.from({ length: 7 }, (_, i) => ({
        start: i * 5,
        end: i * 5 + 2,
        text: String(i),
    }));
    assert.deepEqual(
        lyricSlots(cues, 0).map((x) => x.index),
        [0, 1, 2],
    );
    assert.deepEqual(
        lyricSlots(cues, 2.5).map((x) => x.index),
        [3, 1, 2],
    );
    assert.deepEqual(
        lyricSlots(cues, 7.5).map((x) => x.index),
        [3, 4, 2],
    );
    cues[3].displayAt = 12;
    assert.equal(lyricSlots(cues, 10)[0].index, 0);
    assert.equal(lyricSlots(cues, 12)[0].index, 3);
    assert.equal(shiftTiming({ ...cues[3] }, 2, 1).displayAt, 25);
});
test('LAN pairing rejects anonymous requests and accepts only matching cookie', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'singroom-room-'));
    try {
        const service = roomService(root, 18765),
            req = { socket: { remoteAddress: '192.168.0.2' }, headers: {} };
        assert.equal(service.authorize(req), false);
        assert.equal(service.authorize({ ...req, socket: { remoteAddress: '127.0.0.1' } }), true);
        const token = fs.readFileSync(path.join(root, 'data/room-token.txt'), 'utf8');
        assert.equal(service.authorize({ ...req, headers: { cookie: 'singroom=' + token } }), true);
        assert.equal(service.authorize({ ...req, headers: { cookie: 'singroom=wrong' } }), false);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
