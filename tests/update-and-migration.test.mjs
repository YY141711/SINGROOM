// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { EventEmitter } from 'node:events';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import yazl from 'yazl';
import {
    hashFile,
    extractZip,
    inspectRelease,
    installRelease,
    applyRelease,
    recoverUpdate,
    completeUpdate,
    migrateLegacy,
    safeRelative,
    newerVersion,
    codePath,
} from '../update-package.mjs';
import { prepareUserData, readLibrary, writeLibrary } from '../data-store.mjs';
import { updateRoute } from '../update-service.mjs';
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'singroom-update-'));
function write(root, name, data) {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);
}
async function release(root, version = '2.12.0') {
    const base = path.join(root, 'package/SINGROOM');
    const data = {
        'start.cmd': 'start new',
        'README.md': 'Read me',
        'app/server.mjs': 'new server',
        'app/launch.vbs': 'launch',
        'app/runtime/node.exe': 'node',
        'app/package.json': JSON.stringify({ version }),
        'app/public/index.html': 'new UI',
        'app/update-worker.mjs': 'worker',
    };
    const files = [];
    for (const [name, value] of Object.entries(data)) {
        write(base, name, value);
        const file = path.join(base, name);
        files.push({ path: name, size: fs.statSync(file).size, sha256: await hashFile(file) });
    }
    write(
        base,
        'app/release.json',
        JSON.stringify({ format: 'SINGROOM-RELEASE', schema: 1, version, files }),
    );
    return inspectRelease(path.join(root, 'package'));
}
async function zipFile(file, items) {
    const zip = new yazl.ZipFile();
    for (const [name, value] of Object.entries(items)) zip.addBuffer(Buffer.from(value), name);
    const done = pipeline(zip.outputStream, fs.createWriteStream(file));
    zip.end();
    await done;
}
test('Unified release creates a minimal top level and leaves first library creation to the server', async () => {
    const root = temp();
    try {
        const r = await release(root),
            out = path.join(root, 'installed');
        await installRelease(r, out);
        assert.deepEqual(fs.readdirSync(out).sort(), ['README.md', 'app', 'start.cmd']);
        assert.equal(fs.existsSync(path.join(out, 'app/data/library.json')), false);
        assert.ok(fs.existsSync(path.join(out, 'app/runtime/node.exe')));
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
test('Version comparison refuses same version and downgrades; update targets never include user directories', () => {
    assert.equal(newerVersion('2.12.0', '2.10.0'), true);
    assert.equal(newerVersion('2.12.0', '2.12.0'), false);
    assert.equal(newerVersion('2.9.0', '2.12.0'), false);
    assert.throws(() => newerVersion('latest', '2.12.0'));
    for (const p of [
        'app/data/library.json',
        'app/media/a.wav',
        'app/runtime/python/python.exe',
        'app/models/a',
        'app/cache/a',
        'app/backgrounds/a',
        'app/standby-videos/a',
    ])
        assert.equal(codePath(p), false);
});
test('Safe ZIP paths reject traversal, Windows device names, ADS, backslashes and trailing dots', () => {
    for (const p of [
        '../x',
        '/x',
        'C:/x',
        'app\\x',
        'app/x:stream',
        'app/NUL.txt',
        'app/abc.',
        'app/abc ',
        'app//x',
    ])
        assert.throws(() => safeRelative(p), p);
    assert.equal(safeRelative('SINGROOM/media/日本語.wav'), 'SINGROOM/media/日本語.wav');
});
test('ZIP extraction verifies complete file content and rejects case-colliding names', async () => {
    const root = temp();
    try {
        const zip = path.join(root, 'input.zip');
        await zipFile(zip, {
            'SINGROOM/data/library.json': '{"songs":[]}',
            'SINGROOM/media/曲.wav': 'sound',
        });
        const stage = path.join(root, 'stage');
        await extractZip(zip, stage);
        assert.equal(fs.readFileSync(path.join(stage, 'SINGROOM/media/曲.wav'), 'utf8'), 'sound');
        const duplicate = path.join(root, 'dup.zip');
        await zipFile(duplicate, { 'A.txt': 'a', 'a.txt': 'b' });
        await assert.rejects(extractZip(duplicate, path.join(root, 'dup')), /重複/);
        await assert.rejects(extractZip(zip, path.join(root, 'small'), { maxBytes: 1 }), /上限/);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
test('Release inspection rejects changed hashes and manifests attempting to overwrite user data', async () => {
    const root = temp();
    try {
        const r = await release(root);
        write(r.base, 'app/server.mjs', 'tampered');
        await assert.rejects(inspectRelease(path.join(root, 'package')), /一致/);
        const m = r.manifest;
        m.files[0].path = 'app/data/library.json';
        fs.writeFileSync(r.manifestFile, JSON.stringify(m));
        await assert.rejects(inspectRelease(path.join(root, 'package')), /不正/);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
test('Updating changes program files, retires previously tracked code and preserves data/runtime/models byte for byte', async () => {
    const root = temp();
    try {
        const r = await release(root),
            install = path.join(root, 'install');
        await installRelease(r, install);
        write(install, 'app/server.mjs', 'old');
        write(install, 'app/old.mjs', 'obsolete');
        write(
            install,
            'app/release.json',
            JSON.stringify({
                ...r.manifest,
                files: [...r.manifest.files, { path: 'app/old.mjs' }],
            }),
        );
        const preserved = [
            'data/library.json',
            'media/song.wav',
            'backgrounds/自然/a.mp4',
            'standby-videos/a.mp4',
            'runtime/python/a.dll',
            'models/model.bin',
            'cache/abcdefghijk/aligned.json',
        ];
        for (const name of preserved) write(install, 'app/' + name, 'private:' + name);
        await applyRelease(r, install, path.join(root, 'backup'));
        assert.equal(fs.readFileSync(path.join(install, 'app/server.mjs'), 'utf8'), 'new server');
        assert.equal(fs.existsSync(path.join(install, 'app/old.mjs')), false);
        for (const name of preserved)
            assert.equal(
                fs.readFileSync(path.join(install, 'app/' + name), 'utf8'),
                'private:' + name,
            );
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
test('A replacement error rolls program files back without touching user data', async () => {
    const root = temp();
    try {
        const r = await release(root),
            install = path.join(root, 'install');
        await installRelease(r, install);
        write(install, 'start.cmd', 'old launcher');
        write(install, 'app/server.mjs', 'old server');
        write(install, 'app/data/library.json', 'private');
        await assert.rejects(
            applyRelease(r, install, path.join(root, 'backup'), {
                beforeCopy: (item) => {
                    if (item.path === 'app/server.mjs') throw Error('simulated disk failure');
                },
            }),
            /simulated/,
        );
        assert.equal(fs.readFileSync(path.join(install, 'start.cmd'), 'utf8'), 'old launcher');
        assert.equal(fs.readFileSync(path.join(install, 'app/server.mjs'), 'utf8'), 'old server');
        assert.equal(
            fs.readFileSync(path.join(install, 'app/data/library.json'), 'utf8'),
            'private',
        );
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
test('An interrupted child update can be recovered after moving the installation', async () => {
    const root = temp();
    try {
        const install = path.join(root, 'install');
        const moved = path.join(root, '移動 テスト');
        const job = '.singroom-update/' + randomUUID();
        const backup = path.join(install, job, 'backup');
        const r = await release(root);
        await installRelease(r, install);
        write(install, 'app/server.mjs', 'previous program');
        write(install, 'UserData/data/library.json', 'personal');
        const script = `
            import {inspectRelease,applyRelease} from ${JSON.stringify(new URL('../update-package.mjs', import.meta.url).href)};
            const [stage,install,backup] = process.argv.slice(1);
            await applyRelease(await inspectRelease(stage),install,backup,{
                protectRestart:true,
                beforeCopy(item){if(item.path==='app/release.json')process.exit(77)}
            });`;
        const child = spawnSync(
            process.execPath,
            ['--input-type=module', '-e', script, path.join(root, 'package'), install, backup],
            { windowsHide: true, encoding: 'utf8' },
        );
        assert.equal(child.status, 77, child.stderr);
        fs.renameSync(install, moved);
        const read = (rel) => fs.readFileSync(path.join(moved, rel), 'utf8');
        const last = job + '/backup/app/release.json';
        const saved = read(last);
        write(moved, last, 'damaged');
        assert.throws(() => recoverUpdate(moved), /破損/);
        assert.equal(read('app/server.mjs'), 'new server');
        write(moved, last, saved);
        assert.equal(recoverUpdate(moved), 'restored');
        assert.equal(read('app/server.mjs'), 'previous program');
        assert.equal(read('UserData/data/library.json'), 'personal');
        assert.equal(recoverUpdate(moved), 'clean');
        const retry = path.join(moved, '.singroom-update', randomUUID(), 'backup');
        await applyRelease(r, moved, retry, { protectRestart: true });
        assert.equal(recoverUpdate(moved), 'busy');
        completeUpdate(moved, retry);
        assert.equal(recoverUpdate(moved), 'clean');
        assert.equal(read('app/server.mjs'), 'new server');
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
test('Updates reject a linked target before making the first change', async () => {
    const root = temp();
    try {
        const r = await release(root),
            install = path.join(root, 'install');
        await installRelease(r, install);
        fs.rmSync(path.join(install, 'app/public'), { recursive: true });
        const outside = path.join(root, 'outside');
        fs.mkdirSync(outside);
        write(outside, 'index.html', 'keep');
        try {
            fs.symlinkSync(
                outside,
                path.join(install, 'app/public'),
                process.platform === 'win32' ? 'junction' : 'dir',
            );
        } catch (e) {
            if (e.code === 'EPERM') return;
            throw e;
        }
        write(install, 'start.cmd', 'old');
        await assert.rejects(applyRelease(r, install, path.join(root, 'backup')), /リンク/);
        assert.equal(fs.readFileSync(path.join(install, 'start.cmd'), 'utf8'), 'old');
        assert.equal(fs.readFileSync(path.join(outside, 'index.html'), 'utf8'), 'keep');
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
test('Legacy migration retains library fields, users/history/media/Python and replaces only bundled Node', async () => {
    const root = temp();
    try {
        const r = await release(root),
            legacy = path.join(root, 'legacy'),
            old = path.join(legacy, 'SINGROOM'),
            out = path.join(root, 'new');
        const db = {
            songs: [
                {
                    id: 's',
                    title: '曲',
                    url: '/media/a.wav',
                    notesMemo: 'credit',
                    unknown: { x: 1 },
                },
            ],
            settings: {
                custom: 'keep',
                standbyBgms: [{ url: '/media/a.wav', name: '待機' }],
                resultBgm: '/media/result.wav',
            },
            history: [{ id: 'h', songId: 's' }],
            users: [{ id: 'u', name: '歌唱者' }],
            extra: 'preserve',
        };
        const raw = JSON.stringify(db);
        write(old, 'data/library.json', raw);
        write(old, 'media/a.wav', 'audio');
        write(old, 'media/result.wav', 'result audio');
        write(old, 'runtime/python/python.exe', 'Python');
        write(old, 'runtime/node.exe', 'old Node');
        write(old, 'cache/abcdefghijk/aligned.json', 'alignment');
        const report = await migrateLegacy(legacy, r, out);
        assert.equal(report.songs, 1);
        assert.equal(fs.readFileSync(path.join(out, 'app/data/library.json'), 'utf8'), raw);
        assert.equal(fs.readFileSync(path.join(old, 'data/library.json'), 'utf8'), raw);
        assert.equal(fs.readFileSync(path.join(out, 'app/runtime/node.exe'), 'utf8'), 'node');
        assert.equal(
            fs.readFileSync(path.join(out, 'app/runtime/python/python.exe'), 'utf8'),
            'Python',
        );
        assert.equal(fs.readFileSync(path.join(out, 'app/media/a.wav'), 'utf8'), 'audio');
        assert.equal(
            fs.readFileSync(path.join(out, 'app/media/result.wav'), 'utf8'),
            'result audio',
        );
        await assert.rejects(migrateLegacy(legacy, r, out), /既に/);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
test('Split song data survives migration, first launch and reopening a moved copy', async () => {
    const root = temp();
    const saved = process.env.SINGROOM_USER_DATA;
    delete process.env.SINGROOM_USER_DATA;
    try {
        const legacy = path.join(root, '旧環境', 'SINGROOM'),
            out = path.join(root, '新しい 環境');
        const file = path.join(legacy, 'data/library.json');
        const lib = {
            songs: [
                {
                    id: 'piece',
                    title: '移行試験',
                    type: 'file',
                    url: '/media/song.wav',
                    duration: 600,
                    lyricText: '  未来  \n',
                    cues: [{ text: '未来', start: 598, end: 599.8, part: 'heart' }],
                    notes: [{ start: 598, end: 598.45, midi: 57 }],
                },
            ],
            settings: { language: 'en', standbyBgms: [{ url: '/media/song.wav', volume: 0.3 }] },
            history: [{ songId: 'piece', userId: 'u' }],
            users: [{ id: 'u', name: '利用者', favorites: ['piece'] }],
        };
        write(legacy, 'media/song.wav', 'audio');
        write(legacy, 'data/library.json', JSON.stringify(lib));
        writeLibrary(file, lib);
        const expected = readLibrary(file);
        assert.equal(expected.songs[0].notes[0].midi, 57);
        const pkg = await release(root);
        const parts = path.join(legacy, 'Songs');
        fs.renameSync(parts, parts + '-missing');
        await assert.rejects(migrateLegacy(legacy, pkg, out), /Songs/);
        assert.equal(fs.existsSync(out), false);
        fs.renameSync(parts + '-missing', parts);
        await migrateLegacy(legacy, pkg, out);
        const user = prepareUserData(path.join(out, 'app'));
        assert.deepEqual(readLibrary(path.join(user, 'data/library.json')), expected);
        const moved = path.join(root, '移動後');
        fs.renameSync(out, moved);
        const reopened = prepareUserData(path.join(moved, 'app'));
        assert.deepEqual(readLibrary(path.join(reopened, 'data/library.json')), expected);
        assert.equal(fs.readFileSync(path.join(reopened, 'media/song.wav'), 'utf8'), 'audio');
        assert.deepEqual(readLibrary(file), expected);
    } finally {
        if (saved !== undefined) process.env.SINGROOM_USER_DATA = saved;
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('Update API is local-only, reports layout/version, and blocks inspection while songs or reservations are active', async () => {
    const root = temp();
    try {
        const r = await release(root),
            install = path.join(root, 'install');
        await installRelease(r, install);
        const call = async (method, url, address = '127.0.0.1', state) => {
            const req = Readable.from([]);
            req.method = method;
            req.socket = { remoteAddress: address };
            let status, data;
            await updateRoute(
                req,
                {
                    writeHead(s) {
                        status = s;
                    },
                    end(v) {
                        data = JSON.parse(v);
                    },
                },
                new URL('http://localhost' + url),
                { root: path.join(install, 'app'), port: 18808, roomState: () => state },
            );
            return { status, data };
        };
        assert.equal((await call('GET', '/api/update/status', '192.168.1.2')).status, 403);
        const status = await call('GET', '/api/update/status');
        assert.equal(status.data.version, '2.12.0');
        assert.equal(status.data.layout, true);
        assert.equal(
            (await call('POST', '/api/update/inspect', '127.0.0.1', { phase: 'playing' })).status,
            409,
        );
        assert.equal(
            (await call('POST', '/api/update/inspect', '127.0.0.1', { phase: 'idle', queue: [{}] }))
                .status,
            409,
        );
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
test('Release inspection refuses extra unverified executable files', async () => {
    const root = temp();
    try {
        const r = await release(root);
        write(r.base, 'app/public/extra.js', 'not listed');
        await assert.rejects(inspectRelease(path.join(root, 'package')), /一覧にない/);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
test('Concurrent apply requests start one updater only', async () => {
    const root = temp();
    try {
        const r = await release(root),
            install = path.join(root, 'install');
        await installRelease(r, install);
        write(install, 'app/package.json', JSON.stringify({ version: '2.11.0' }));
        const zip = path.join(root, 'release.zip'),
            items = { 'SINGROOM/app/release.json': fs.readFileSync(r.manifestFile) };
        for (const item of r.manifest.files)
            items['SINGROOM/' + item.path] = fs.readFileSync(path.join(r.base, item.path));
        await zipFile(zip, items);
        let spawned = 0;
        const launch = () => {
            spawned++;
            const child = new EventEmitter();
            child.unref = () => {};
            queueMicrotask(() => child.emit('spawn'));
            return child;
        };
        const call = async (url, body) => {
            const req = Readable.from([body]);
            req.method = 'POST';
            req.socket = { remoteAddress: '127.0.0.1' };
            let status, data;
            await updateRoute(
                req,
                {
                    writeHead(s) {
                        status = s;
                    },
                    end(v) {
                        data = JSON.parse(v);
                    },
                },
                new URL('http://localhost' + url),
                { root: path.join(install, 'app'), port: 18809, launch, shutdown: () => {} },
            );
            return { status, data };
        };
        const inspection = await call('/api/update/inspect', fs.readFileSync(zip));
        const body = JSON.stringify({
            id: inspection.data.id,
            reopenWindow: true,
            touchWindow: true,
        });
        const results = await Promise.all([
            call('/api/update/apply', body),
            call('/api/update/apply', body),
        ]);
        assert.deepEqual(results.map((r) => r.status).sort(), [202, 409]);
        assert.equal(spawned, 1);
        const config = JSON.parse(
            fs.readFileSync(
                path.join(install, '.singroom-update', inspection.data.id, 'config.json'),
            ),
        );
        assert.equal(config.reopenWindow, true);
        assert.equal(config.touchWindow, true);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('Portables use the live library and retain the Python runtime beside it', async () => {
    const root = temp();
    try {
        const pkg = await release(root);
        for (const layout of ['UserData', 'app/UserData']) {
            const legacy = path.join(root, 'old', layout.replace('/', '-'));
            const data = path.join(legacy, layout);
            const out = path.join(root, 'new', layout.replace('/', '-'));
            const db = { songs: [], history: [{ id: 'live' }], settings: { autoMicLatency: true } };
            write(legacy, 'app/data/library.json',
                JSON.stringify({ songs: [], history: [{ id: 'stale' }], settings: {} }));
            write(legacy, 'app/runtime/python/python.exe', 'Python environment');
            write(data, 'data/library.json', JSON.stringify(db));
            write(data, 'models/model.ckpt', 'trained data');

            const report = await migrateLegacy(legacy, pkg, out);
            assert.equal(report.sourceLibrary, layout + '/data/library.json');
            assert.deepEqual(readLibrary(path.join(out, 'app/data/library.json')), db);
            assert.equal(fs.readFileSync(path.join(out, 'app/models/model.ckpt'), 'utf8'), 'trained data');
            assert.equal(fs.readFileSync(path.join(out, 'app/runtime/python/python.exe'), 'utf8'),
                'Python environment');
            assert.equal(fs.readFileSync(path.join(out, 'app/runtime/node.exe'), 'utf8'), 'node');

            write(data, 'data/library.json', '{');
            const invalid = out + '-invalid';
            await assert.rejects(migrateLegacy(legacy, pkg, invalid), /現在のライブラリー/);
            assert.equal(fs.existsSync(invalid), false);
        }
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('Migration asks for a single installation when a backup holds two karaoke libraries', async () => {
    const root = temp();
    try {
        const stage = path.join(root, 'old');
        const library = JSON.stringify({ songs: [], history: [], settings: {} });
        write(stage, 'first/UserData/data/library.json', library);
        write(stage, 'second/app/data/library.json', library);
        const pkg = await release(root);
        const out = path.join(root, 'next');
        await assert.rejects(migrateLegacy(stage, pkg, out), /複数のSINGROOM/);
        assert.equal(fs.existsSync(out), false);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('First startup can resume migration after copying media without overwriting it', () => {
    const root = temp();
    const originalEnv = process.env.SINGROOM_USER_DATA;
    delete process.env.SINGROOM_USER_DATA;
    try {
        const app = path.join(root, 'app');
        const lib = { songs: [], history: [{ id: 'retained' }], settings: { volume: 0.3 } };
        write(app, 'media/song.wav', 'audio');
        write(app, 'data/library.json', JSON.stringify(lib));
        assert.throws(() => prepareUserData(app, {
            onProgress: ({ directory }) => {
                if (directory === 'data') throw Error('interrupted');
            },
        }), /interrupted/);
        const pending = path.join(root, 'UserData');
        assert.equal(fs.existsSync(path.join(pending, 'migration.json')), false);
        assert.equal(fs.readFileSync(path.join(pending, 'media/song.wav'), 'utf8'), 'audio');
        const data = prepareUserData(app);
        assert.deepEqual(readLibrary(path.join(data, 'data/library.json')), lib);
        assert.equal(fs.readFileSync(path.join(data, 'media/song.wav'), 'utf8'), 'audio');
        assert.deepEqual(readLibrary(path.join(app, 'data/library.json')), lib);
    } finally {
        if (originalEnv !== undefined) process.env.SINGROOM_USER_DATA = originalEnv;
        fs.rmSync(root, { recursive: true, force: true });
    }
});
