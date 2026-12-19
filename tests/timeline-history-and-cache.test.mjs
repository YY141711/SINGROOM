// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
    TimelineHistory,
    retimeCue,
    splitCue,
    pasteItems,
    intersects,
} from '../public/timeline-edit-model.js';
import { cacheSummary, clearCache, cleanupTemporary, cacheProcessBusy } from '../cache-service.mjs';
import { systemRoute } from '../system-service.mjs';
import { Readable } from 'node:stream';
const cue = {
    text: '未来へ進もう',
    start: 2,
    end: 6,
    displayAt: 1,
    chorus: true,
    words: [{ surface: '未来', start: 2, end: 3, mora: [{ text: 'み', start: 2, end: 2.3 }] }],
};
test('Undo redo preserves nested captions, ignores noops and discards redo after a new edit', () => {
    const h = new TimelineHistory(2),
        a = { cues: [cue] },
        b = { cues: [retimeCue(cue, 4, 12)] },
        c = { cues: [] };
    assert.equal(h.record(a, a), false);
    h.record(a, b);
    assert.deepEqual(h.undo(b), a);
    assert.deepEqual(h.redo(a), b);
    h.undo(b);
    h.record(a, c);
    assert.equal(h.redo(c), null);
});
test('Timing changes and paste shift hierarchies without altering the source', () => {
    const copy = pasteItems(
        [
            { kind: 'cue', value: cue },
            { kind: 'note', value: { start: 3, end: 4, midi: 60 } },
        ],
        10,
    );
    assert.equal(copy[0].value.start, 10);
    assert.equal(copy[0].value.words[0].mora[0].start, 10);
    assert.equal(copy[0].value.displayAt, 9);
    assert.equal(copy[1].value.start, 11);
    assert.equal(cue.words[0].start, 2);
    assert.equal(copy[0].value.chorus, true);
});
test('Caption stretch preserves anchored word and mora proportions and advance display time', () => {
    const c = retimeCue(cue, 4, 12);
    assert.equal(c.words[0].start, 4);
    assert.equal(c.words[0].end, 6);
    assert.equal(c.words[0].mora[0].end, 4.6);
    assert.equal(c.displayAt, 2);
    assert.equal(c.end, 12);
    assert.equal(c.timing_source, 'manual');
    assert.equal(cue.end, 6);
});
test('Caption splitting conserves original text and removes invalid old word/ruby timing', () => {
    const [a, b] = splitCue({ ...cue, ruby: [{}] }, 4);
    assert.equal(a.text + b.text, cue.text);
    assert.equal(a.end, b.start);
    assert.equal(a.words, undefined);
    assert.equal(b.ruby, undefined);
    assert.equal(a.chorus, true);
    assert.throws(() => splitCue(cue, 2));
});
test('Marquee includes partially intersected blocks but not nearby notes', () => {
    assert.equal(
        intersects(
            { x: 20, y: 100, width: 100, height: 42 },
            { x: 100, y: 90, width: 40, height: 30 },
        ),
        true,
    );
    assert.equal(
        intersects(
            { x: 20, y: 200, width: 100, height: 12 },
            { x: 100, y: 90, width: 40, height: 30 },
        ),
        false,
    );
});
test('Cache cleanup only removes its whitelisted category and preserves media/models/unknown files', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'singroom-cache-'));
    try {
        for (const name of [
            'cache/jobs/a',
            'cache/tmp',
            'cache/krk/a',
            'cache/local-123456789012345678901234',
            'cache/abcdefghijk',
            'cache/unknown-private',
            'media',
            'models',
        ]) {
            fs.mkdirSync(path.join(root, name), { recursive: true });
            fs.writeFileSync(path.join(root, name, 'keep.txt'), 'data');
        }
        assert.equal(cacheSummary(root).find((x) => x.kind === 'analysis').files, 2);
        clearCache(root, 'analysis');
        assert.ok(fs.existsSync(path.join(root, 'cache/jobs/a/keep.txt')));
        assert.throws(() => clearCache(root, '../media'));
        cleanupTemporary(root);
        assert.equal(fs.existsSync(path.join(root, 'cache/jobs')), false);
        for (const name of ['media', 'models', 'cache/unknown-private'])
            assert.ok(fs.existsSync(path.join(root, name, 'keep.txt')));
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
test('Active setup prevents automatic cleanup', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'singroom-cache-'));
    try {
        fs.mkdirSync(path.join(root, 'runtime'), { recursive: true });
        fs.mkdirSync(path.join(root, 'cache/tmp'), { recursive: true });
        fs.writeFileSync(
            path.join(root, 'runtime/setup.lock'),
            JSON.stringify({ pid: process.pid }),
        );
        assert.equal(cacheProcessBusy(root), true);
        cleanupTemporary(root);
        assert.ok(fs.existsSync(path.join(root, 'cache/tmp')));
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
test('Cache cleanup refuses junctions pointing outside cache', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'singroom-cache-'));
    try {
        fs.mkdirSync(path.join(root, 'cache/jobs'), { recursive: true });
        fs.mkdirSync(path.join(root, 'media'));
        fs.writeFileSync(path.join(root, 'media/keep'), 'safe');
        try {
            fs.symlinkSync(
                path.join(root, 'media'),
                path.join(root, 'cache/jobs/link'),
                process.platform === 'win32' ? 'junction' : 'dir',
            );
        } catch (e) {
            if (e.code === 'EPERM') return;
            throw e;
        }
        assert.throws(() => clearCache(root, 'temporary'));
        assert.equal(fs.readFileSync(path.join(root, 'media/keep'), 'utf8'), 'safe');
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
test('Cache API blocks remote deletion and busy processes, allows local cleanup after completion', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'singroom-cache-api-'));
    const previous = process.env.SINGROOM_USER_DATA;
    process.env.SINGROOM_USER_DATA = path.join(root, 'UserData');
    try {
        fs.mkdirSync(path.join(root, 'UserData/cache/tmp'), { recursive: true });
        fs.writeFileSync(path.join(root, 'UserData/cache/tmp/test'), 'temporary');
        const call = async (method, address = '127.0.0.1') => {
            const req = Readable.from([JSON.stringify({ kind: 'temporary' })]);
            req.method = method;
            req.socket = { remoteAddress: address };
            let status, data;
            await systemRoute(
                req,
                {
                    writeHead(s) {
                        status = s;
                    },
                    end(v) {
                        data = JSON.parse(v);
                    },
                },
                new URL('http://localhost/api/system/cache'),
                root,
            );
            return { status, data };
        };
        assert.equal((await call('POST', '192.168.1.10')).status, 403);
        assert.ok(fs.existsSync(path.join(root, 'UserData/cache/tmp/test')));
        fs.mkdirSync(path.join(root, 'UserData/runtime'));
        fs.writeFileSync(
            path.join(root, 'UserData/runtime/setup.lock'),
            JSON.stringify({ pid: process.pid }),
        );
        assert.equal((await call('GET')).data.busy, true);
        assert.equal((await call('POST')).status, 409);
        fs.rmSync(path.join(root, 'UserData/runtime/setup.lock'));
        assert.equal((await call('POST')).status, 200);
        assert.equal(fs.existsSync(path.join(root, 'UserData/cache/tmp')), false);
        assert.throws(() => clearCache(root, 'constructor'));
    } finally {
        if (previous === undefined) delete process.env.SINGROOM_USER_DATA;
        else process.env.SINGROOM_USER_DATA = previous;
        fs.rmSync(root, { recursive: true, force: true });
    }
});
