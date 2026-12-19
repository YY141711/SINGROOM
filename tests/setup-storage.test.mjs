// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setupStorage } from '../setup-storage.mjs';
test('Setup storage measures the added Python environment without counting song assets', async () => {
    const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'singroom-setup-storage-'));
    try {
        const root = path.join(parent, 'app');
        fs.mkdirSync(path.join(root, 'runtime/python'), { recursive: true });
        fs.mkdirSync(path.join(root, 'media'));
        fs.writeFileSync(path.join(root, 'runtime/python', 'test.txt'), '12345');
        fs.writeFileSync(path.join(root, 'media', 'song.wav'), '123456789');
        const measured = await setupStorage(root);
        assert.equal(measured.bytes, 5);
        assert.equal(measured.complete, true);
    } finally {
        fs.rmSync(parent, { recursive: true, force: true });
    }
});
