// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { keyboardCells, modifyKana } from '../public/search-keyboard-model.js';
import { captionLanes, captionPart, interludeWindow } from '../public/caption-parts.js';
import { renderRolling } from '../public/rolling-lyrics.js';
import { parseUST, ignoredUstLyric } from '../public/engine.js';
import { queueEntry } from '../public/room-model.js';
import { retimeCue, splitCue } from '../public/timeline-edit-model.js';
test('Interlude gates future lyrics before the rest and reveals them one second before its end', () => {
    const cues = [
            { text: '前', start: 0, end: 2 },
            { text: '間奏', start: 3, end: 10, kind: 'interlude' },
            { text: '後', start: 10, end: 12 },
        ],
        root = {};
    renderRolling(root, cues, 1);
    assert.ok(root.innerHTML.includes('前'));
    assert.ok(!root.innerHTML.includes('後'));
    renderRolling(root, cues, 2.5);
    assert.ok(root.innerHTML.includes('♪ 間奏'));
    assert.ok(!root.innerHTML.includes('前') && !root.innerHTML.includes('後'));
    renderRolling(root, cues, 8.9);
    assert.ok(root.innerHTML.includes('♪ 間奏'));
    renderRolling(root, cues, 9);
    assert.ok(root.innerHTML.includes('後'));
    assert.ok(!root.innerHTML.includes('♪ 間奏'));
    assert.equal(interludeWindow(cues, 11).from, 10);
});
test('Several interludes reset lyric blocks without leaking later verses', () => {
    const cues = [
            { text: 'A', start: 0, end: 2 },
            { kind: 'interlude', text: 'I', start: 2, end: 6 },
            { text: 'B', start: 6, end: 7 },
            { kind: 'interlude', text: 'I2', start: 8, end: 13 },
            { text: 'C', start: 13, end: 15 },
        ],
        root = {};
    renderRolling(root, cues, 5);
    assert.ok(root.innerHTML.includes('B'));
    assert.ok(!root.innerHTML.includes('C'));
    renderRolling(root, cues, 7.5);
    assert.ok(root.innerHTML.includes('♪ 間奏'));
    renderRolling(root, cues, 12);
    assert.ok(root.innerHTML.includes('C'));
    assert.ok(!root.innerHTML.includes('B'));
});
test('Caption lanes pack overlaps; explicit vertical placement and part stay across retiming/splitting', () => {
    const cues = [
        { start: 0, end: 4 },
        { start: 1, end: 3 },
        { start: 4, end: 5 },
        { start: 1, end: 2, lane: 3 },
    ];
    assert.deepEqual(captionLanes(cues), [0, 1, 0, 3]);
    const cue = { text: '二人で', start: 1, end: 3, part: 'spade', lane: 1 };
    assert.equal(retimeCue(cue, 2, 4).part, 'spade');
    assert.equal(splitCue(cue, 2)[1].lane, 1);
    const root = {};
    renderRolling(root, [cue], 2);
    assert.ok(root.innerHTML.includes('♠') && root.innerHTML.includes(captionPart('spade').color));
});
test('50 sound keyboard places dedicated small kana and wide controls without a space key', () => {
    const keys = keyboardCells(true);
    const find = (label) => keys.find((k) => k.label === label);
    assert.equal(find('わ').row, 1);
    assert.equal(find('を').row, 2);
    assert.equal(find('ん').row, 3);
    assert.equal(find('゛').row, 4);
    assert.equal(find('゜').row, 5);
    assert.equal(find('ー').row, 6);
    for (const c of 'ぁぃぅぇぉっゃゅょ') assert.equal(find(c).row, 6);
    for (const action of ['mode', 'back', 'clear', 'search'])
        assert.equal(keys.find((k) => k.action === action).span, 2);
    assert.ok(!find('小文字'));
    assert.ok(!find('空白'));
    assert.equal(modifyKana('は', 'voiced'), 'ば');
    assert.equal(modifyKana('は', 'semi'), 'ぱ');
    assert.ok(!keyboardCells(false).some((k) => /[a-z]/.test(k.label)));
    assert.equal(keyboardCells(false).find((k) => k.action === 'mode').label, 'かな');
});
test('Guide level is per reservation and original boolean callers remain valid', () => {
    assert.equal(queueEntry({ songId: 's', guide: true, guideLevel: 0.5 }).guideLevel, 0.5);
    assert.equal(queueEntry({ songId: 's', guide: true }).guideLevel, 0.18);
    assert.equal(queueEntry({ songId: 's', guide: false, guideLevel: 0.5 }).guideLevel, 0);
});
test('UST marker removal preserves timing and connected-speech aliases', () => {
    const text =
            '[#SETTING]\nTempo=120\n' +
            ['あ', 'br', 'aが', 'a が', 'BR2', 'R', '-', 'n い']
                .map(
                    (lyric, i) =>
                        `[#${String(i).padStart(4, '0')}]\nLength=480\nNoteNum=60\nLyric=${lyric}`,
                )
                .join('\n'),
        notes = parseUST(new TextEncoder().encode(text).buffer)[0].notes;
    assert.deepEqual(
        notes.map((n) => n.lyric),
        ['あ', 'aが', 'a が', 'n い'],
    );
    assert.deepEqual(
        notes.map((n) => n.start),
        [0, 1, 1.5, 3.5],
    );
    assert.equal(ignoredUstLyric('brが'), false);
    assert.equal(ignoredUstLyric('aが'), false);
});
test('UST marker matching never removes ordinary lyrics or alias prefixes', () => {
    for (const marker of [' br ', 'BR3', 'breath', 'Breath12', 'pau', 'sil', 'R', '-', '・'])
        assert.equal(ignoredUstLyric(marker), true, marker);
    for (const lyric of ['aが', 'a が', 'brが', 'a br', '息', '吸', '吐', 'cl', '未来', 'あー'])
        assert.equal(ignoredUstLyric(lyric), false, lyric);
    const text =
        '[#SETTING]\nTempo=120\n[#0000]\nLength=480\nNoteNum=60\nLyric=br\nTempo=60\n[#0001]\nLength=480\nNoteNum=62\nLyric=aが';
    const notes = parseUST(new TextEncoder().encode(text).buffer)[0].notes;
    assert.equal(notes.length, 1);
    assert.equal(notes[0].start, 1);
    assert.equal(notes[0].end, 2);
    assert.equal(notes[0].lyric, 'aが');
});
