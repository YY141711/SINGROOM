// SPDX-License-Identifier: GPL-3.0-only
// Only generated fixtures enter this test. Run from benchmark-stage.mjs.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import yazl from 'yazl';
import { readLibrary, writeLibrary } from '../data-store.mjs';
import {
    applyRelease,
    completeUpdate,
    extractZip,
    hashFile,
    inspectRelease,
    recoverUpdate,
} from '../update-package.mjs';

const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const originalText = '  First  \n\n Second  \n';
function check(library, edited = false) {
    const song = library.songs.find((s) => s.id === 'check-noise');
    assert.equal(song.title, edited ? 'Edited fixture' : 'Microphone test fixture');
    assert.equal(song.lyricText, originalText);
    assert.equal(song.cues[0].text, edited ? 'Revised' : 'First');
    assert.equal(song.cues[1].part, 'spade');
    assert.equal(song.notes[0].midi, 57);
    assert.equal(song.url, '/media/fixture.wav');
    assert.equal(song.notesMemo, 'credit');
    if (edited) {
        assert.equal(library.history[0].song, 'Edited fixture');
        assert.equal(library.history[1].userId, 'singer');
        assert.equal(library.history[1].song, 'Microphone test fixture');
        assert.equal(library.history[2].id, 'previous');
    }
    assert.equal(
        library.history.some((h) => h.id === 'previous'),
        true,
    );
    assert.deepEqual(library.users.find((u) => u.id === 'singer').favorites, [song.id]);
    assert.equal(library.settings.standbyBgms[0].volume, 0.35);
    assert.equal(library.settings.resultBgm, '/media/ending.wav');
}
function env(port) {
    const result = {
        ...process.env,
        SINGROOM_PORT: String(port),
        SINGROOM_AUTO_EXIT: '0',
        SINGROOM_LOCAL_ONLY: '1',
    };
    delete result.SINGROOM_USER_DATA;
    delete result.SINGROOM_DATA_FILE;
    return result;
}
function launch(app, port, data) {
    const environment = env(port);
    if (data) environment.SINGROOM_USER_DATA = data;
    return spawn(process.execPath, ['server.mjs'], {
        cwd: app,
        env: environment,
        windowsHide: true,
        stdio: ['ignore', 'ignore', 'inherit'],
    });
}
async function probe(app, port, edited = false, data) {
    const server = launch(app, port, data);
    const stopped = once(server, 'exit');
    try {
        const url = 'http://127.0.0.1:' + port;
        for (let i = 0; i < 100; i++) {
            if (server.exitCode !== null) throw Error('Server exited: ' + server.exitCode);
            const response = await fetch(url + '/api/library').catch(() => null);
            if (!response) {
                await new Promise((resolve) => setTimeout(resolve, 150));
                continue;
            }
            assert.ok(response.ok);
            const library = await response.json();
            check(library, edited);
            assert.equal(library.history.length, edited ? 3 : 1);
            const media = await fetch(url + '/media/fixture.wav');
            assert.ok(media.ok);
            assert.equal((await media.arrayBuffer()).byteLength, 192044);
            return;
        }
        throw Error('Startup timed out');
    } finally {
        server.kill();
        await stopped;
    }
}

export async function migrateFixture(root, temp, port, layout, wave) {
    const split = layout !== 'inline';
    const portable = layout === 'portable';
    const fresh = resolve(process.env.SINGROOM_TEST_RELEASE ||
        join(root, '..', 'SINGROOM-v' + json(join(root, 'package.json')).version + '.zip'));
    const old = split ? fresh : resolve(root, '../SINGROOM-v3.6.0.zip');
    const input = join(temp, '旧環境.zip');
    const source = join(temp, 'source');
    const library = {
        songs: [
            {
                id: 'check-noise',
                title: 'Microphone test fixture',
                type: 'file',
                url: '/media/fixture.wav',
                duration: 6,
                notesMemo: 'credit',
                notes: [{ start: 0, end: 5, midi: 57 }],
                lyricMode: 'custom',
                lyricText: originalText,
                cues: [
                    { start: 1, end: 3, text: 'First', part: 'heart' },
                    { start: 3, end: 5, text: 'Second', part: 'spade' },
                ],
            },
        ],
        users: [{ id: 'singer', name: '利用者', favorites: ['check-noise'] }],
        history: [
            {
                id: 'previous',
                songId: 'check-noise',
                song: 'Microphone test fixture',
                userId: 'singer',
                date: '2026-12-01T12:00:00Z',
            },
        ],
        settings: {
            language: 'ja',
            standbyBgms: [{ url: '/media/bed.wav', volume: 0.35 }],
            resultBgm: '/media/ending.wav',
        },
    };
    const active = portable ? join(source, 'UserData') : source;
    fs.mkdirSync(join(active, 'data'), { recursive: true });
    const file = join(active, 'data/library.json');
    if (portable) {
        fs.mkdirSync(join(source, 'app/data'), { recursive: true });
        fs.writeFileSync(join(source, 'app/data/library.json'), JSON.stringify({
            songs: [], users: [], history: [], settings: {},
        }));
    }
    if (split) writeLibrary(file, library);
    else fs.writeFileSync(file, JSON.stringify(library));
    const zip = new yazl.ZipFile();
    const done = pipeline(zip.outputStream, fs.createWriteStream(input, { flags: 'wx' }));
    for (const rel of fs.readdirSync(source, { recursive: true })) {
        if (fs.statSync(join(source, rel)).isFile())
            zip.addFile(join(source, rel), 'SINGROOM/' + rel.replaceAll('\\', '/'));
    }
    for (const name of ['fixture', 'bed', 'ending'])
        zip.addBuffer(wave, (portable ? 'SINGROOM/UserData/media/' : 'SINGROOM/media/') + name + '.wav');
    zip.end();
    await done;
    const before = await hashFile(input);
    let install = join(temp, '試験 導入');
    const status = join(temp, 'status.json');
    const child = spawnSync(
        process.execPath,
        [join(root, 'migrate-cli.mjs'), input, old, install, status],
        { windowsHide: true, encoding: 'utf8', timeout: 180000 },
    );
    assert.equal(child.status, 0, child.stderr + child.stdout.slice(-500));
    const state = json(status);
    assert.equal(state.state, 'success');
    assert.equal(state.report.sourceLibrary,
        (portable ? 'SINGROOM/UserData/' : 'SINGROOM/') + 'data/library.json');
    assert.equal(await hashFile(input), before);
    await probe(join(install, 'app'), port);
    console.log('PASS ZIP migration and first server startup', layout);
    let backup;
    const job = () => join(install, '.singroom-update', randomUUID(), 'backup');
    if (!split) {
        const stage = join(temp, 'staging');
        await extractZip(fresh, stage);
        const release = await inspectRelease(stage);
        const manifest = join(install, 'app/release.json');
        const version = json(manifest).version;
        assert.equal(version, '3.6.0');
        const script = `
            import {applyRelease,inspectRelease} from ${JSON.stringify(new URL('../update-package.mjs', import.meta.url).href)};
            const [stage,install,backup]=process.argv.slice(1);
            await applyRelease(await inspectRelease(stage),install,backup,{
                protectRestart:true,beforeCopy(item){if(item.path==='app/release.json')process.exit(77)}
            });`;
        const stopped = spawnSync(
            process.execPath,
            ['--input-type=module', '-e', script, stage, install, job()],
            { windowsHide: true, encoding: 'utf8', timeout: 180000 },
        );
        assert.equal(stopped.status, 77, stopped.stderr);
        const moved = join(temp, '移動 復旧');
        fs.renameSync(install, moved);
        install = moved;
        assert.equal(recoverUpdate(install), 'restored');
        assert.equal(json(join(install, 'app/release.json')).version, version);
        await probe(join(install, 'app'), port);
        console.log('PASS interrupted update, relocation, rollback and startup');
        backup = job();
        await applyRelease(release, install, backup, { protectRestart: true });
        assert.equal(json(join(install, 'app/release.json')).version, release.manifest.version);
    }
    const app = join(install, 'app');
    if (backup) {
        await probe(app, port);
        completeUpdate(install, backup);
    }
    assert.equal(recoverUpdate(install), 'clean');
    // Replay the migrated data from the working tree without building a release.
    const data = join(install, 'UserData');
    const verify = async () => {
        for (const name of ['fixture', 'bed', 'ending'])
            assert.ok(fs.readFileSync(join(data, 'media', name + '.wav')).equals(wave));
        check(readLibrary(join(data, 'data/library.json')), true);
        const copied = join(temp, '復元 試験');
        fs.cpSync(data, copied, { recursive: true, errorOnExist: true, force: false });
        await probe(root, port, true, copied);
        assert.equal(await hashFile(input), before);
        console.log('PASS edited library, three history entries, user, media and restart', install);
    };
    return {
        start: () => launch(root, port, data),
        ready: check,
        verify,
    };
}
