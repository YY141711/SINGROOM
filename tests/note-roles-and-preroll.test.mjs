// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from './helpers/editor-vm.mjs';
import { evaluate } from '../public/engine.js';
import { noteAt } from '../public/microphone.js';
import { splitKaraoke, joinKaraoke } from '../public/karaoke-data.js';
import { timelineHarness } from './helpers/timeline-harness.mjs';
test('Chorus and interlude notes cannot collect input or contribute to scores', () => {
    const notes = [
        { start: 0, end: 1, midi: 60 },
        { start: 1, end: 2, midi: 60, chorus: true },
        { start: 2, end: 3, midi: 60, kind: 'interlude' },
    ];
    assert.equal(noteAt(notes, 0.5), 0);
    assert.equal(noteAt(notes, 1.5), -1);
    assert.equal(noteAt(notes, 2.5), -1);
    const frames = Array.from({ length: 120 }, (_, i) => ({
        t: i * 0.025,
        target: 60,
        midi: i < 40 ? 60 : 70,
        confidence: 1,
        rms: 0.1,
        noteIndex: Math.floor(i / 40),
    }));
    const result = evaluate(frames, notes);
    assert.equal(result.valid, true);
    assert.ok(Math.abs(result.accuracy - 100) < 1e-9);
    assert.equal(result.coverage, 1);
    assert.equal(
        evaluate(
            frames.filter((f) => f.t >= 1),
            notes,
        ).valid,
        false,
    );
});
test('Note chorus/interlude roles survive local split and join without losing melody', () => {
    const notes = [
        { start: 0, end: 1, midi: 60, chorus: true },
        { start: 1, end: 2, midi: 62, kind: 'interlude' },
    ];
    const parts = splitKaraoke({ notes, cues: [], duration: 2 });
    const joined = joinKaraoke(parts.lyrics, parts.karaoke, parts.pitch);
    assert.deepEqual(joined.notes, notes);
});
test('Part changes apply to selected notes and can restore scoring with Undo', async () => {
    const h = timelineHarness();
    await h.ctx.openTimeline();
    h.ctx.choose('note', 0);
    h.$('timelinePart').value = 'chorus';
    h.$('timelinePart').onchange();
    h.$('timelineApply').onclick();
    assert.equal(h.saved().notes[0].chorus, true);
    assert.equal(h.saved().notes[1].chorus, undefined);
    h.$('timelineUndo').onclick();
    h.$('timelineApply').onclick();
    assert.equal(h.saved().notes[0].chorus, undefined);
});
test('Single click scrub retains selected stretch range; blank double click clears it', async () => {
    const h = timelineHarness();
    await h.ctx.openTimeline();
    h.ctx.choose('note', 0);
    const svg = h.$('timelineSvg');
    svg.onpointerdown({
        button: 0,
        target: { dataset: {}, closest: () => null },
        clientX: 400,
        clientY: 40,
        pointerId: 1,
    });
    svg.onpointerup({});
    assert.deepEqual(Array.from(h.ctx.noteStretchIndices()), [0]);
    svg.ondblclick({ target: { closest: () => null }, clientX: 400, clientY: 40 });
    assert.deepEqual(Array.from(h.ctx.noteStretchIndices()), [0, 1]);
});
test('Pre-roll publish cannot bring the reservation list back over song introduction', () => {
    const nodes = new Map(),
        ctx = {
            db: { settings: {}, songs: [] },
            $: (id) => {
                if (!nodes.has(id)) nodes.set(id, {});
                return nodes.get(id);
            },
            esc: String,
        };
    vm.createContext(ctx);
    const source = fs
        .readFileSync(new URL('../public/player.js', import.meta.url), 'utf8')
        .replace(/^import[\s\S]*?;\r?\n/gm, '')
        .replace(/^export \{[\s\S]*? from .*;\r?\n/gm, '')
        .replaceAll('export ', '');
    vm.runInContext(source + '\nglobalThis.P=Player', ctx);
    const p = Object.create(ctx.P.prototype);
    Object.assign(p, { song: { title: 'test' }, queue: [], phase: 'intro', lineupVisible: true });
    p.lineup();
    assert.equal(nodes.get('lineupCard').hidden, false);
    p.lineupVisible = false;
    p.lineup();
    assert.equal(nodes.get('lineupCard').hidden, true);
    p.phase = 'playing';
    p.lineup();
    assert.equal(nodes.get('lineupCard').hidden, true);
});
