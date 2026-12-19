// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { splitKaraoke } from '../public/karaoke-data.js';
import { midiBytes } from '../public/midi-model.js';
import { parseUST, parseMIDI, evaluate } from '../public/engine.js';
import { parseCaptions } from '../public/model.js';
const root = fileURLToPath(new URL('../', import.meta.url));
function wav() {
    const samples = 16000,
        b = Buffer.alloc(44 + samples * 2);
    b.write('RIFF');
    b.writeUInt32LE(b.length - 8, 4);
    b.write('WAVEfmt ', 8);
    b.writeUInt32LE(16, 16);
    b.writeUInt16LE(1, 20);
    b.writeUInt16LE(1, 22);
    b.writeUInt32LE(16000, 24);
    b.writeUInt32LE(32000, 28);
    b.writeUInt16LE(2, 32);
    b.writeUInt16LE(16, 34);
    b.write('data', 36);
    b.writeUInt32LE(samples * 2, 40);
    for (let i = 0; i < samples; i++)
        b.writeInt16LE(
            Math.round(3000 * Math.sin((i * 2 * Math.PI * 261.626) / 16000)),
            44 + i * 2,
        );
    return b;
}
test('Fresh server accepts local data, blocks acquisition, persists split data across restart', async () => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'singroom-api-public-'));
    const listener = net.createServer();
    listener.listen(0, '127.0.0.1');
    await once(listener, 'listening');
    const port = listener.address().port;
    await new Promise((r) => listener.close(r));
    const base = 'http://127.0.0.1:' + port;
    let child;
    const launch = async () => {
        child = spawn(process.execPath, [path.join(root, 'server.mjs')], {
            cwd: root,
            windowsHide: true,
            env: {
                ...process.env,
                SINGROOM_USER_DATA: temp,
                SINGROOM_PORT: String(port),
                SINGROOM_AUTO_EXIT: '0',
                SINGROOM_LOCAL_ONLY: '1',
            },
        });
        let log = '';
        child.stdout.on('data', (b) => (log += b));
        child.stderr.on('data', (b) => (log += b));
        for (let i = 0; i < 100; i++) {
            if (child.exitCode !== null) throw Error('Server exited: ' + log);
            try {
                const r = await fetch(base + '/api/version');
                if (r.ok) return;
            } catch {}
            await new Promise((r) => setTimeout(r, 50));
        }
        throw Error('Server not ready: ' + log);
    };
    const stop = async () => {
        if (child && child.exitCode === null) {
            const closed = once(child, 'exit');
            child.kill();
            await closed;
        }
    };
    const call = async (url, body) => {
        const response = await fetch(base + url, {
            method: body === undefined ? 'GET' : 'POST',
            headers: { Origin: base, 'Content-Type': 'application/json' },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        return { status: response.status, data: await response.json() };
    };
    try {
        await launch();
        assert.deepEqual(await call('/api/room'), { status: 200, data: { links: [] } });
        const page = await fetch(base);
        assert.equal(page.status, 200);
        assert.ok(page.headers.get('content-security-policy').includes("frame-src 'none'"));
        const initial = (await call('/api/library')).data;
        assert.equal(initial.songs.length, 0);
        assert.equal(initial.settings.experimentalCenteredPitch, false);
        assert.equal(initial.settings.accompanimentLeakEnabled, false);
        assert.equal(initial.settings.playbackEnvironment, 'speakers');
        const rejectedEnvironment = await call('/api/change', {
            action: 'settings',
            settings: { playbackEnvironment: 'unknown' },
        });
        assert.equal(rejectedEnvironment.status, 400);
        const invalidSetting = await call('/api/change', {
            action: 'settings',
            settings: { experimentalCenteredPitch: 'true' },
        });
        assert.equal(invalidSetting.status, 400);
        const enabled = await call('/api/change', {
            action: 'settings',
            settings: { experimentalCenteredPitch: true },
        });
        assert.equal(enabled.status, 200);
        for (const url of ['/api/lyrics', '/api/provider', '/api/krk/export'])
            assert.equal((await call(url)).status, 410);
        const uploaded = await fetch(base + '/api/upload?name=synthetic.wav', {
            method: 'POST',
            headers: { Origin: base },
            body: wav(),
        });
        assert.equal(uploaded.status, 200);
        const source = (await uploaded.json()).url;
        assert.equal((await fetch(base + source)).status, 200);
        const videoBytes = Buffer.from([0, 0, 0, 24, 102, 116, 121, 112, 105, 115, 111, 109]);
        const movieUpload = await fetch(base + '/api/upload?name=fixture.mp4', {
            method: 'POST',
            headers: { Origin: base },
            body: videoBytes,
        });
        assert.equal(movieUpload.status, 200);
        const movie = (await movieUpload.json()).url;
        assert.ok(movie.endsWith('.mp4'));
        assert.deepEqual(Buffer.from(await (await fetch(base + movie)).arrayBuffer()), videoBytes);
        const midi = parseMIDI(midiBytes([{ start: 0, end: 0.5, midi: 60 }]).buffer)[0].notes;
        const ust = parseUST(
            new TextEncoder().encode(
                '[#SETTING]\nTempo=120\n[#0000]\nLength=480\nLyric=aが\nNoteNum=60',
            ).buffer,
        )[0].notes;
        assert.equal(ust[0].lyric, 'aが');
        assert.equal(midi.length, 1);
        const s = {
            id: 'synthetic',
            title: 'Generated integration',
            type: 'file',
            url: source,
            duration: 1,
            notes: ust,
            melodyOriginal: ust,
            lyricText: '  原文\n\n残す  \n',
            cues: parseCaptions('[00:00.00]検証\n[00:00.50]終了'),
            genre: 'その他',
            tags: ['新タグ', 'テストタグ'],
            visual: { type: 'file', url: movie },
            instrumentalSource: { type: 'file', url: source },
            analysisSource: { type: 'file', url: movie },
        };
        const saved = await call('/api/change', { action: 'song', song: s });
        assert.equal(saved.status, 200);
        assert.deepEqual(saved.data.recentTags, ['新タグ', 'テストタグ']);
        assert.equal(saved.data.songs[0].cues[0].text, '検証');
        const raw = JSON.parse(fs.readFileSync(path.join(temp, 'data/library.json')));
        assert.equal(raw.songs[0].notes, undefined);
        assert.equal(raw.songs[0].cues, undefined);
        assert.ok(!JSON.stringify(splitKaraoke(s).karaoke).includes('検証'));
        await call('/api/change', {
            action: 'song',
            song: { ...s, id: 'tagged', tags: ['あとから使用'] },
        });
        const metadataOnly = await call('/api/change', {
            action: 'song',
            song: { ...s, titleReading: 'てすと' },
        });
        assert.deepEqual(metadataOnly.data.recentTags, ['あとから使用', '新タグ', 'テストタグ']);
        const invalid = await call('/api/change', {
            action: 'song',
            song: { ...s, type: 'youtube', url: 'https://example.invalid/song' },
        });
        assert.equal(invalid.status, 400);
        const analysis = await call('/api/alignment', {
            operation: 'prepareAudio',
            source: { type: 'youtube', videoId: '00000000000' },
        });
        assert.equal(analysis.status, 400);
        const frames = Array.from({ length: 20 }, (_, i) => ({
            t: i * 0.02,
            midi: 60,
            target: 60,
            rms: 0.1,
        }));
        assert.ok(evaluate(frames, ust).valid);
        fs.writeFileSync(path.join(temp, 'data/protected.txt'), 'keep');
        await stop();
        await launch();
        const restored = (await call('/api/library')).data;
        assert.equal(restored.settings.experimentalCenteredPitch, true);
        assert.deepEqual(restored.recentTags, ['あとから使用', '新タグ', 'テストタグ']);
        assert.equal(restored.songs[0].cues[0].text, '検証');
        assert.equal(restored.songs[0].notes[0].lyric, 'aが');
        assert.equal(restored.songs[0].lyricText, s.lyricText);
        assert.deepEqual(restored.songs[0].melodyOriginal, s.melodyOriginal);
        assert.equal(raw.songs[0].melodyOriginal, undefined);
        assert.equal(restored.songs[0].url, source);
        assert.equal(restored.songs[0].visual.url, movie);
        assert.equal(restored.songs[0].analysisSource.url, movie);
        assert.equal(fs.readFileSync(path.join(temp, 'data/protected.txt'), 'utf8'), 'keep');
    } finally {
        await stop();
        fs.rmSync(temp, { recursive: true, force: true });
    }
});
