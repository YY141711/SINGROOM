// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { systemRoute } from '../system-service.mjs';
import { avoidCaptionOverlaps } from '../public/timeline-lanes.js';
import { localeFor } from '../languages.mjs';
test('Caption moves skip occupied lanes and do not move existing captions', () => {
    const cues = [
        { start: 0, end: 4, lane: 0 },
        { start: 0, end: 4, lane: 1 },
        { start: 1, end: 3, lane: 0 },
    ];
    const result = avoidCaptionOverlaps(cues, [2]);
    assert.equal(result.blocked, false);
    assert.equal(cues[2].lane, 2);
    assert.equal(cues[0].lane, 0);
});
test('Language selection rejects paths and provides English with Japanese fallback', () => {
    const root = fileURLToPath(new URL('../', import.meta.url));
    assert.equal(localeFor(root, 'en').translate('scoring.title'), 'Scoring');
    assert.equal(localeFor(root, '../../secret').language, 'ja');
});
test('Setup removal only launches a fixed package list and rejects remote requests', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'singroom-remove-test-'));
    fs.mkdirSync(path.join(root, 'runtime/python'), { recursive: true });
    fs.writeFileSync(path.join(root, 'runtime/python/python.exe'), 'fixture');
    const req = (address) => {
        const r = Readable.from([JSON.stringify({ kind: 'vocals' })]);
        r.method = 'POST';
        r.socket = { remoteAddress: address };
        return r;
    };
    const res = () => ({
        writeHead(status) {
            this.status = status;
        },
        end(data) {
            this.data = JSON.parse(data);
        },
    });
    let args;
    const child = new EventEmitter();
    try {
        const remote = res();
        await systemRoute(
            req('192.168.1.2'),
            remote,
            new URL('http://localhost/api/system/setup-remove'),
            root,
            () => {
                throw Error('must not launch');
            },
        );
        assert.equal(remote.status, 403);
        const local = res();
        await systemRoute(
            req('127.0.0.1'),
            local,
            new URL('http://localhost/api/system/setup-remove'),
            root,
            (...values) => {
                args = values;
                return child;
            },
        );
        assert.equal(local.status, 202);
        assert.deepEqual(args[1], ['-m', 'pip', 'uninstall', '--yes', 'demucs']);
        child.emit('close', 0);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
