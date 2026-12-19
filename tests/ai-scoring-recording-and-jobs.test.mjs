// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { EventEmitter } from 'node:events';
import { AiRecording } from '../public/ai-recording.js';
import { scoreAiFrames } from '../public/ai-scoring-model.js';
import { createAiScoringService, aiScoringBusy, validateAiRequest } from '../ai-scoring-service.mjs';

const notes = [{ start: 0, end: 2, midi: 69 }];
const segments = [{ start: 0, end: 2, tempo: 1, key: 0 }];
const frames = Array.from({ length: 100 }, (_, i) => ({
    t: i * 0.02,
    midi: 69,
    confidence: 0.99,
    rms: 0.1,
}));

test('AI PCM uses the song clock, overlapping windows, tempo and seek without concatenation', async () => {
    const recording = new AiRecording(16000, 10);
    const samples = Float32Array.from(
        { length: 1600 },
        (_, i) => 0.2 * Math.sin((i * 2 * Math.PI * 440) / 16000),
    );
    recording.add(samples, 16000, 0.05);
    recording.add(samples, 16000, 0.09);
    assert.equal(recording.length, 2240);
    assert.equal(recording.segments.length, 1);
    recording.add(samples, 16000, 0.24, 2, 3);
    assert.equal(recording.segments.at(-1).tempo, 2);
    recording.truncate(0.1);
    assert.equal(recording.length, 1600);
    assert.equal(recording.segments.length, 1);
    const wav = new DataView(await (await recording.wav()).arrayBuffer());
    assert.equal(wav.getUint32(24, true), 16000);
    assert.equal(wav.getUint32(40, true), 3200);
    assert.ok(Math.abs(wav.getInt16(44 + 19 * 2, true)) > 200);
    assert.equal(recording.pcm.length, 0);
});
test('Long AI recordings release PCM and fail explicitly instead of silently truncating', async () => {
    const r = new AiRecording(16000, 1);
    r.add(new Float32Array(1600), 16000, 2);
    assert.equal(r.exceeded, true);
    await assert.rejects(r.wav(), /duration/);
});
test('AI comparison uses measured pitch, optional octave matching, tempo/key, real silence and rests', () => {
    const good = scoreAiFrames(frames, notes, segments);
    const wrong = scoreAiFrames(
        frames.map((f) => ({ ...f, midi: 73 })),
        notes,
        segments,
    );
    assert.equal(good.valid, true);
    assert.ok(good.accuracy > wrong.accuracy + 80);
    assert.ok(
        scoreAiFrames(
            frames.map((f) => ({ ...f, midi: 57 })),
            notes,
            segments,
        ).accuracy > 99,
    );
    assert.ok(
        scoreAiFrames(
            frames.map((f) => ({ ...f, midi: 57 })),
            notes,
            segments,
            false,
        ).accuracy < 1,
    );
    assert.ok(
        scoreAiFrames(
            frames.map((f) => ({ ...f, midi: 60 })),
            notes,
            [{ ...segments[0], key: 3, tempo: 2 }],
        ).accuracy > 99,
    );
    assert.equal(
        scoreAiFrames(
            frames.map((f) => ({ ...f, rms: 0 })),
            notes,
            segments,
        ).valid,
        false,
    );
    assert.equal(scoreAiFrames(frames, [{ ...notes[0], chorus: true }], segments).valid, false);
    assert.equal(
        scoreAiFrames(frames, [{ ...notes[0], kind: 'interlude' }], segments).valid,
        false,
    );
    assert.throws(() => scoreAiFrames([{ ...frames[0], rms: NaN }], notes, segments), /Invalid/);
});
test('AI metadata rejects overlapping references, invalid clocks and excessive duration', () => {
    const data = { historyId: 'h', mic: 1, device: 'cpu', notes, segments };
    assert.equal(validateAiRequest(data).notes[0].midi, 69);
    assert.throws(() => validateAiRequest({ ...data, notes: [...notes, ...notes] }), /Overlapping/);
    assert.throws(
        () => validateAiRequest({ ...data, segments: [{ ...segments[0], end: 601 }] }),
        /clock/,
    );
    assert.throws(() => validateAiRequest({ ...data, device: 'arbitrary-command' }), /Invalid/);
});

test('AI jobs serialize microphones, preserve ordinary history, delete private audio and handle model failures', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'singroom-ai-test-'));
    const dbFile = path.join(root, 'library.json');
    const ordinary = [
        { mic: 1, result: { valid: true, score: 80 } },
        { mic: 2, result: { valid: true, score: 82 } },
    ];
    fs.writeFileSync(
        dbFile,
        JSON.stringify({ songs: [], history: [{ id: 'h', results: ordinary }] }),
    );
    let running = 0,
        maximum = 0,
        fail = false;
    const launch = (_exe, args) => {
        const child = new EventEmitter();
        child.stdout = new EventEmitter();
        child.stderr = new EventEmitter();
        child.kill = () => {};
        const request = JSON.parse(fs.readFileSync(args.at(-1)));
        maximum = Math.max(maximum, ++running);
        setTimeout(() => {
            child.stdout.emit(
                'data',
                Buffer.from('SINGROOM_AI:{"progress":0.5,"stage":"pitch"}\n'),
            );
            if (!fail)
                fs.writeFileSync(
                    request.output,
                    JSON.stringify({
                        frames,
                        device: 'cpu',
                        model: { name: 'test-adapter' },
                        elapsed_seconds: 0.1,
                        rtf: 0.05,
                    }),
                );
            else child.stderr.emit('data', Buffer.from('Synthetic inference failure'));
            running--;
            child.emit('close', fail ? 1 : 0);
        }, 20);
        return child;
    };
    const route = createAiScoringService({
        root,
        userRoot: root,
        dbFile,
        readiness: async () => ({ aiScoring: true }),
        launch,
    });
    async function request(url, method = 'GET', body = '', local = true, headers = {}) {
        const req = Readable.from([
            Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)),
        ]);
        req.method = method;
        req.headers = headers;
        req.socket = { remoteAddress: local ? '127.0.0.1' : '192.168.1.2' };
        const res = {
            writeHead(code) {
                this.code = code;
            },
            end(value) {
                this.data = JSON.parse(value);
            },
        };
        await route(req, res, new URL(url, 'http://localhost'));
        return res;
    }
    async function wait(id) {
        for (let i = 0; i < 100; i++) {
            const { data } = await request('/api/ai-scoring/jobs/' + id);
            if (['done', 'error'].includes(data.state)) return data;
            await new Promise((r) => setTimeout(r, 5));
        }
        throw Error('test job timeout');
    }
    try {
        assert.equal((await request('/api/ai-scoring/model', 'POST', 'model')).code, 400);
        const registration = await request(
            '/api/ai-scoring/model',
            'POST',
            'trusted test checkpoint',
            true,
            { 'x-singroom-trusted-model': 'yes' },
        );
        assert.equal(registration.code, 200, JSON.stringify(registration.data));
        assert.equal((await request('/api/ai-scoring/status')).data.ready, true);
        assert.equal((await request('/api/ai-scoring/jobs', 'POST', {}, false)).code, 403);
        const ids = [];
        for (const mic of [1, 2]) {
            const { data } = await request('/api/ai-scoring/jobs', 'POST', {
                historyId: 'h',
                mic,
                device: 'cpu',
                notes,
                segments,
            });
            ids.push(data.id);
            await request(
                '/api/ai-scoring/jobs/' + data.id + '/audio',
                'PUT',
                'synthetic audio fixture',
            );
        }
        assert.equal(aiScoringBusy(), true);
        assert.equal(
            (
                await request('/api/ai-scoring/model', 'POST', 'x', true, {
                    'x-singroom-trusted-model': 'yes',
                })
            ).code,
            409,
        );
        await Promise.all(ids.map(wait));
        assert.equal(maximum, 1);
        assert.equal(aiScoringBusy(), false);
        const history = JSON.parse(fs.readFileSync(dbFile)).history[0];
        assert.deepEqual(history.results, ordinary);
        assert.equal(history.aiResults.length, 2);
        assert.ok(history.aiResults.every((r) => r.result.valid));
        assert.deepEqual(fs.readdirSync(path.join(root, 'cache/jobs')), []);
        fail = true;
        fs.writeFileSync(
            dbFile,
            JSON.stringify({ songs: [], history: [{ id: 'failed', results: ordinary }] }),
        );
        const { data } = await request('/api/ai-scoring/jobs', 'POST', {
            historyId: 'failed',
            mic: 1,
            device: 'cpu',
            notes,
            segments,
        });
        await request('/api/ai-scoring/jobs/' + data.id + '/audio', 'PUT', 'fixture');
        assert.equal((await wait(data.id)).state, 'error');
        assert.deepEqual(JSON.parse(fs.readFileSync(dbFile)).history[0].results, ordinary);
        assert.equal(JSON.parse(fs.readFileSync(dbFile)).history[0].aiResults[0].state, 'error');
        fail = false;
        fs.writeFileSync(
            dbFile,
            JSON.stringify({ songs: [], history: [{ id: 'cleared', results: ordinary }] }),
        );
        const cleared = await request('/api/ai-scoring/jobs', 'POST', {
            historyId: 'cleared',
            mic: 1,
            device: 'cpu',
            notes,
            segments,
        });
        await request('/api/ai-scoring/jobs/' + cleared.data.id + '/audio', 'PUT', 'fixture');
        fs.writeFileSync(dbFile, JSON.stringify({ songs: [], history: [] }));
        await wait(cleared.data.id);
        assert.deepEqual(JSON.parse(fs.readFileSync(dbFile)).history, []);
        fs.writeFileSync(
            dbFile,
            JSON.stringify({ songs: [], history: [{ id: 'cancelled', results: ordinary }] }),
        );
        const cancelled = await request('/api/ai-scoring/jobs', 'POST', {
            historyId: 'cancelled',
            mic: 1,
            device: 'cpu',
            notes,
            segments,
        });
        await request('/api/ai-scoring/jobs/' + cancelled.data.id + '/audio', 'PUT', 'fixture');
        await request('/api/ai-scoring/jobs/' + cancelled.data.id + '/cancel', 'POST');
        for (let i = 0; i < 100; i++) {
            const status = await request('/api/ai-scoring/jobs/' + cancelled.data.id);
            if (status.data.state === 'cancelled') break;
            await new Promise((r) => setTimeout(r, 5));
        }
        assert.equal(
            (await request('/api/ai-scoring/jobs/' + cancelled.data.id)).data.state,
            'cancelled',
        );
        assert.deepEqual(JSON.parse(fs.readFileSync(dbFile)).history[0].results, ordinary);
        assert.deepEqual(fs.readdirSync(path.join(root, 'cache/jobs')), []);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
