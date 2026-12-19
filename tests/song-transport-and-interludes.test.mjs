// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import vm from './helpers/editor-vm.mjs';
import {
    linkedSource,
    niconicoId,
    durationLabel,
    versionsFor,
    mixValue,
    dateLabel,
} from '../public/song-info-model.js';
import { splitCue } from '../public/timeline-edit-model.js';
import { displayLines, renderRolling } from '../public/rolling-lyrics.js';
import { captureSongTime } from '../public/microphone.js';
test('Nico URLs are canonical, refuse other hosts/auth/path injection and retain ID', () => {
    for (const url of ['https://www.nicovideo.jp/watch/sm12345?x=1', 'https://nico.ms/sm12345'])
        assert.deepEqual(linkedSource('niconico', url), {
            type: 'niconico',
            videoId: 'sm12345',
            url: 'https://www.nicovideo.jp/watch/sm12345',
        });
    for (const url of [
        'https://evil.nicovideo.jp/watch/sm12345',
        'https://user@nicovideo.jp/watch/sm12345',
        'https://nico.ms/sm12345/extra',
        'file:///watch/sm12345',
    ])
        assert.equal(niconicoId(url), null);
    assert.throws(() => linkedSource('niconico', 'http://localhost/private'));
});
test('Duration, date, mixer limits and alternate version matching are deterministic', () => {
    assert.equal(durationLabel(243.7), '4:03');
    assert.equal(durationLabel(0), '長さ未取得');
    assert.equal(dateLabel(new Date(2026, 11, 31)), '26/12/31');
    assert.equal(mixValue('tempo', 9), 1.5);
    assert.equal(mixValue('echo', 9), 0.5);
    assert.equal(mixValue('mic', -1), 0);
    assert.throws(() => mixValue('tempo', NaN));
    assert.equal(
        versionsFor({ id: 'root', title: '曲', artist: '歌手' }, [
            { id: 'a', originalSongId: 'root' },
            { id: 'b', originalSong: { title: '曲', artist: '歌手' } },
            { id: 'c', originalSong: { title: '曲', artist: '他' } },
        ]).length,
        2,
    );
});
test('Split defaults to a continuous line; explicit line break remains independent', () => {
    const original = { text: '未来へ進もう', start: 2, end: 6 };
    const parts = splitCue(original, 4);
    assert.equal(parts[1].lineBreak, false);
    assert.equal(displayLines(parts).length, 1);
    assert.equal(displayLines(splitCue(original, 4, true)).length, 2);
    const root = {};
    renderRolling(root, parts, 4.5);
    assert.equal((root.innerHTML.match(/class="rolling-line"/g) || []).length, 3);
    assert.ok(root.innerHTML.includes(parts[0].text) && root.innerHTML.includes(parts[1].text));
});
test('Active interlude contains no adjacent lyrics, including word-level captions', () => {
    const root = {};
    renderRolling(
        root,
        [
            { text: '前の歌詞', start: 0, end: 2 },
            {
                text: '保持する元の歌詞',
                kind: 'interlude',
                start: 2,
                end: 5,
                words: [{ surface: '漏らさない', start: 2, end: 3 }],
            },
            { text: '次の歌詞', start: 5, end: 8 },
        ],
        3,
    );
    assert.ok(root.innerHTML.includes('♪ 間奏'));
    assert.ok(!root.innerHTML.includes('歌詞') && !root.innerHTML.includes('漏らさない'));
    assert.equal((root.innerHTML.match(/rolling-line/g) || []).length, 1);
});
test('Microphone latency stays in song time after tempo change', () => {
    assert.equal(captureSongTime(10, 5, 4.9, 4800, 48000, 100, 0.05, 1.5), 9.55);
});
test('Player tempo applies to local accompaniment, visual and guide', () => {
    const notices = [],
        media = {},
        visual = {},
        ctx = {
            console,
            db: { settings: {} },
            mixValue,
            toast: (m) => notices.push(m),
            $: (id) => (id === 'media' ? media : id === 'visual' ? visual : {}),
            Audio: class {},
        };
    vm.createContext(ctx);
    const source = fs
        .readFileSync(new URL('../public/player.js', import.meta.url), 'utf8')
        .replace(/^import[\s\S]*?;\r?\n/gm, '')
        .replace(/^export \{[\s\S]*? from .*;\r?\n/gm, '')
        .replaceAll('export ', '');
    vm.runInContext(source + '\nglobalThis.P=Player;', ctx);
    const p = Object.create(ctx.P.prototype);
    Object.assign(p, {
        song: { type: 'file' },
        mix: { audio: 0.7, guide: 0.2, mic: 0, echo: 0 },
        guideMedia: { volume: 0 },
        singers: [],
        syncVisual() {},
    });
    p.setTempo(1.2);
    assert.equal(media.playbackRate, 1.2);
    assert.equal(visual.playbackRate, 1.2);
    assert.equal(p.guideMedia.playbackRate, 1.2);
    assert.equal(notices.length, 0);
});
