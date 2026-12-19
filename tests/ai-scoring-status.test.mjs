// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { additionalScoring } from '../public/ai-scoring.js';
test('Disabled AI never calls inference; failed AI retains ordinary score', async () => {
    const ordinary = { score: 90 };
    let calls = 0;
    const infer = async () => {
        calls++;
        throw Error('model unavailable');
    };
    const base = {
        ordinary,
        audio: { duration: 10 },
        reference: { notes: [{ start: 0, end: 1, midi: 60 }] },
        infer,
    };
    assert.equal((await additionalScoring({ ...base, enabled: false })).state, 'disabled');
    assert.equal(calls, 0);
    const failed = await additionalScoring({ ...base, enabled: true });
    assert.equal(failed.state, 'error');
    assert.equal(failed.ordinary, ordinary);
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { createAiScoringService } from '../ai-scoring-service.mjs';
import { atomicJSON, readLibrary } from '../data-store.mjs';

test('Only the active take can start early and its result attaches only to a matching history item', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'singroom-early-ai-'));
    const db = path.join(root, 'data', 'library.json');
    const model = path.join(root, 'models', 'ai-scoring');
    const id = 'outro-take';
    let current = null;
    try {
        atomicJSON(db, { songs: [], history: [], settings: {} });
        fs.mkdirSync(model, { recursive: true });
        fs.writeFileSync(path.join(model, 'model.ckpt'), 'test metadata only');
        atomicJSON(path.join(model, 'metadata.json'), { approved: true, sha256: '0'.repeat(64) });
        const route = createAiScoringService({
            root, userRoot: root, dbFile: db,
            readiness: async () => ({ aiScoring: true }),
            allowEarly: take => take === current,
        });
        const post = async (url, value) => {
            const req = Readable.from([Buffer.from(JSON.stringify(value))]);
            req.method = 'POST';
            req.socket = { remoteAddress: '127.0.0.1' };
            let body, status;
            await route(req, {
                writeHead(code) { status = code; },
                end(text) { body = JSON.parse(text); },
            }, new URL(url, 'http://localhost'));
            return { status, body };
        };
        const job = {
            early: true, historyId: id, device: 'cpu', mic: 1,
            notes: [{ start: 0, end: 1, midi: 60 }],
            segments: [{ start: 0, end: 1, tempo: 1, key: 0 }],
        };
        assert.equal((await post('/api/ai-scoring/jobs', job)).status, 400);
        current = id;
        const allowed = await post('/api/ai-scoring/jobs', job);
        assert.equal(allowed.status, 201);
        const cancelled = await post('/api/ai-scoring/jobs/' + allowed.body.id + '/cancel', {});
        assert.equal(cancelled.status, 200);
        assert.deepEqual(readLibrary(db).history, []);
        const unrelated = { id, results: [{ mic: 2 }] };
        route.attachCompleted(unrelated);
        assert.equal(unrelated.aiResults, undefined);
        const entry = { id, results: [{ mic: 1, result: { score: 88 } }] };
        route.attachCompleted(entry);
        assert.equal(entry.results[0].result.score, 88);
        assert.equal(entry.aiResults[0].state, 'cancelled');
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
