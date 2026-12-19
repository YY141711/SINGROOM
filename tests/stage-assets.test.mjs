// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { assetDestination, assetRoute } from '../assets.mjs';
import { Readable } from 'node:stream';
test('Asset uploads preserve categories, keep files portable, and reject traversal and unsupported types', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'singroom-assets-'));
    try {
        fs.mkdirSync(path.join(root, 'backgrounds', '恋愛風'), { recursive: true });
        fs.mkdirSync(path.join(root, 'standby-videos'));
        const dest = assetDestination(root, 'background', '恋愛風', 'test.mp4');
        assert.ok(dest.file.startsWith(path.join(root, 'backgrounds', '恋愛風') + path.sep));
        assert.throws(() => assetDestination(root, 'background', '../../secret', 'a.mp4'));
        assert.throws(() => assetDestination(root, 'standby', '', 'bad.exe'));
        let response;
        const res = {
                writeHead() {},
                end(s) {
                    response = JSON.parse(s);
                },
            },
            req = Readable.from([Buffer.from('test-video-bytes')]);
        req.method = 'POST';
        await assetRoute(
            req,
            res,
            new URL('http://localhost/api/assets/upload?kind=standby&name=fixture.webm'),
            root,
        );
        assert.match(response.url, /^\/standby-videos\//);
        assert.equal(fs.readdirSync(path.join(root, 'standby-videos')).length, 1);
        await assetRoute({ method: 'GET' }, res, new URL('http://localhost/api/assets'), root);
        assert.equal(response.standby, 1);
        assert.deepEqual(response.categories, [{ name: '恋愛風', count: 0 }]);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
