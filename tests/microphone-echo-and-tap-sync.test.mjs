// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, scoringPitch } from '../public/engine.js';
import { DisplayPitch, echoGraph } from '../public/microphone.js';
import { stampRow } from '../public/tap-sync-model.js';
import { recognizedNotes } from '../public/timeline-model.js';
import { renderRolling } from '../public/rolling-lyrics.js';
import { privateAddress } from '../room-service.mjs';
import { systemRoute } from '../system-service.mjs';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const notes = [{ start: 0, end: 3, midi: 72 }];
function frames(midi) {
    return Array.from({ length: 75 }, (_, i) => ({
        t: i * 0.04,
        midi: midi + 0.12 * Math.sin(i),
        target: 72,
        rms: 0.1 + 0.02 * Math.sin(i * 0.1),
        confidence: 0.99,
    }));
}
test('Octave scoring accepts lower/higher octaves, preserves real range and rejects wrong pitch class', () => {
    const normal = evaluate(frames(72), notes),
        low = evaluate(frames(60), notes),
        high = evaluate(frames(84), notes),
        wrong = evaluate(frames(61.5), notes);
    assert.ok(Math.abs(low.accuracy - normal.accuracy) < 0.001);
    assert.ok(high.accuracy > 99);
    assert.ok(low.range[0] < 61);
    assert.ok(wrong.accuracy < 50);
    assert.ok(evaluate(frames(60), notes, 0, false).accuracy < 10);
    assert.equal(scoringPitch(null, 72), null);
});
test('Display smoothing limits small tremor, follows real melody jumps and leaves raw frames intact', () => {
    const smooth = new DisplayPitch();
    const raw = [60, 60.3, 59.7, 60.2];
    const shown = raw.map((v) => smooth.update(v));
    assert.ok(Math.max(...shown) - Math.min(...shown) < 0.15);
    assert.equal(smooth.update(67), 67);
    assert.deepEqual(raw, [60, 60.3, 59.7, 60.2]);
    assert.equal(smooth.update(null), null);
});
test('Recognized note bars use smoothed octave mapped display pitch', () => {
    const f = [{ t: 1, midi: 48, displayMidi: 60.1, target: 60, noteIndex: 0 }];
    assert.equal(recognizedNotes(f, 0)[0].midi, 60);
    assert.equal(recognizedNotes(f, 0)[0].matched, true);
    assert.equal(f[0].midi, 48);
});
test('Separate start/end passes never rewrite another row and repeat cleanly', () => {
    const cues = [
        { start: 0, end: 5, text: 'a' },
        { start: 5, end: 10, text: 'b' },
        { start: 10, end: 15, text: 'c' },
    ];
    [2, 8, 18].forEach((t, i) => stampRow(cues, i, 'start', t));
    const starts = cues.map((c) => c.start);
    [4, 12, 22].forEach((t, i) => stampRow(cues, i, 'end', t));
    assert.deepEqual(
        cues.map((c) => c.start),
        starts,
    );
    assert.deepEqual(
        cues.map((c) => c.end),
        [4, 12, 22],
    );
    stampRow(cues, 1, 'start', 9);
    assert.equal(cues[0].end, 4);
    assert.equal(cues[1].end, 12);
    assert.throws(() => stampRow(cues, 2, 'end', 10));
    assert.equal(cues[2].end, 22);
});
test('Chorus caption is static yellow class, escaped; interlude keeps lyrics as source', () => {
    const root = { innerHTML: '' };
    renderRolling(root, [{ text: '<歌>', start: 1, end: 3, chorus: true }], 2, false);
    assert.match(root.innerHTML, /chorus-line/);
    assert.match(root.innerHTML, /rolling-sung" hidden/);
    assert.ok(!root.innerHTML.includes('<歌>'));
    const cue = {
        text: '戻せる歌詞',
        start: 1,
        end: 3,
        kind: 'interlude',
        words: [
            { surface: '残', start: 1, end: 2 },
            { surface: 'す', start: 2, end: 3 },
        ],
    };
    renderRolling(root, [cue], 2, false);
    assert.match(root.innerHTML, /♪ 間奏/);
    assert.equal(cue.text, '戻せる歌詞');
    assert.equal((root.innerHTML.match(/class="rolling-word"/g) || []).length, 1);
});
test('QR distinguishes private interfaces and global IPv4', () => {
    for (const ip of [
        '10.0.0.1',
        '192.168.1.2',
        '172.16.1.1',
        '172.31.0.1',
        '100.64.0.1',
        '169.254.1.1',
    ])
        assert.equal(privateAddress(ip), true);
    for (const ip of ['8.8.8.8', '172.32.1.1', '192.167.1.1', '999.1.1.1'])
        assert.equal(privateAddress(ip), false);
});
test('Echo has bounded feedback, separates capture input, and disconnects all output nodes', () => {
    const nodes = [];
    const make = () => {
        const n = {
            gain: { value: 0 },
            delayTime: { value: 0 },
            frequency: { value: 0 },
            connections: [],
            connect(x) {
                this.connections.push(x);
                return x;
            },
            disconnect() {
                this.disconnected = true;
            },
        };
        nodes.push(n);
        return n;
    };
    const ctx = { createGain: make, createDelay: make, createBiquadFilter: make, destination: {} },
        input = make();
    const echo = echoGraph(ctx, input, { echoEnabled: true, echoLevel: 2, echoDelay: 3 });
    assert.equal(nodes[2].delayTime.value, 0.5);
    assert.equal(nodes[3].gain.value, 0.24);
    assert.equal(nodes[4].gain.value, 0.5);
    echo.stop();
    assert.ok(nodes.every((n) => n.disconnected));
});
test(
    'Setup launch is local-only, whitelisted, quoted and reports job completion without running an installer',
    { skip: process.platform !== 'win32' },
    async () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), "singroom setup '"));
        fs.writeFileSync(path.join(root, 'setup-vocals.cmd'), '@echo off');
        let spawned;
        const child = new EventEmitter();
        const launch = (...args) => {
            spawned = args;
            return child;
        };
        const request = (kind, address = '127.0.0.1') => {
            const req = Readable.from([JSON.stringify({ kind })]);
            req.method = 'POST';
            req.socket = { remoteAddress: address };
            return req;
        };
        const res = () => ({
            writeHead(status) {
                this.status = status;
            },
            end(body) {
                this.data = JSON.parse(body);
            },
        });
        try {
            const remote = res();
            await systemRoute(
                request('vocals', '192.168.1.2'),
                remote,
                new URL('http://localhost/api/system/setup'),
                root,
                launch,
            );
            assert.equal(remote.status, 403);
            assert.equal(spawned, undefined);
            await assert.rejects(
                systemRoute(
                    request('../start'),
                    res(),
                    new URL('http://localhost/api/system/setup'),
                    root,
                    launch,
                ),
            );
            const out = res();
            await systemRoute(
                request('vocals'),
                out,
                new URL('http://localhost/api/system/setup'),
                root,
                launch,
            );
            assert.equal(out.status, 202);
            assert.equal(spawned[0], 'powershell.exe');
            assert.equal(spawned[2].windowsHide, true);
            assert.match(spawned[1][2], /-WindowStyle Normal/);
            assert.ok(spawned[1][2].includes("setup ''"));
            child.emit('close', 0);
            const status = res();
            await systemRoute(
                { method: 'GET', socket: { remoteAddress: '127.0.0.1' } },
                status,
                new URL('http://localhost/api/system/setup/' + out.data.id),
                root,
                launch,
            );
            assert.equal(status.data.state, 'closed');
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    },
);
