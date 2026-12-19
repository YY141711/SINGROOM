// SPDX-License-Identifier: GPL-3.0-only
// Apply the actual release from the Studio UI in an isolated installation.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { extractZip, hashFile, inspectRelease, recoverUpdate } from '../update-package.mjs';
import { writeLibrary } from '../data-store.mjs';

const { chromium } = await import(process.env.SINGROOM_PLAYWRIGHT
    ? pathToFileURL(process.env.SINGROOM_PLAYWRIGHT).href : 'playwright');
const [previous, next] = process.argv.slice(2).map(file => resolve(file));
assert.ok(previous && next, 'Pass the previous and candidate Windows ZIP paths');
const temp = fs.mkdtempSync(join(tmpdir(), 'singroom-release-update-'));
const installed = join(temp, 'previous');
await extractZip(previous, installed);
const old = await inspectRelease(installed);
const install = join(temp, '更新 総合試験');
fs.renameSync(old.base, install);
const app = join(install, 'app');
const data = join(install, 'UserData');
const node = join(app, 'runtime/node.exe');
const root = fileURLToPath(new URL('../', import.meta.url));
const { version } = JSON.parse(fs.readFileSync(join(root, 'package.json')));
const github = process.env.SINGROOM_TEST_GITHUB_METADATA;
const preload = join(temp, 'github-fixture.mjs');
if (github) {
    for (const file of ['update-service.mjs', 'github-update.mjs', 'update-signature.mjs'])
        fs.copyFileSync(join(root, file), join(app, file));
    fs.cpSync(join(root, 'public'), join(app, 'public'), { recursive: true });
    fs.writeFileSync(preload, `
import fs from 'node:fs';
import { Readable } from 'node:stream';
const live = globalThis.fetch;
globalThis.fetch = (resource, options) => {
    const url = String(resource);
    if (url === 'https://github.com/YY141711/SINGROOM/releases/latest/download/singroom-windows-update.json')
        return Promise.resolve(new Response(fs.readFileSync(${JSON.stringify(github)})));
    if (url === 'https://github.com/YY141711/SINGROOM/releases/download/v${version}/SINGROOM-v${version}.zip')
        return Promise.resolve(new Response(Readable.toWeb(fs.createReadStream(${JSON.stringify(next)}))));
    return live(resource, options);
};`);
}
const song = {
    id: 'release-song', title: '更新後に残る曲', artist: '試験用',
    type: 'file', url: '/media/fixture.wav',
    lyricMode: 'custom', lyricText: '  未来を歌う  \n',
    cues: [{ text: '未来を歌う', start: 1, end: 2, part: 'spade', lane: 1, spaceAfter: true }],
    notes: [{ start: 1, end: 2, midi: 57, part: 'spade' }],
};
const settings = {
    firstRunPending: false, seenReleaseVersion: old.manifest.version,
    volume: 0.36, resultBgm: song.url,
    standbyBgms: [{ url: song.url, name: '待機', volume: 0.45 }],
};
const library = {
    songs: [song], settings, history: [{ id: 'one', songId: song.id, song: song.title }],
    users: [{ id: 'example', name: '試験用の歌唱者', favorites: [song.id] }],
};
writeLibrary(join(data, 'data/library.json'), library);
fs.mkdirSync(join(data, 'media'));
const media = join(data, 'media/fixture.wav');
fs.writeFileSync(media, Buffer.from('release media fixture'));
const hash = await hashFile(media);
const stub = createServer().listen(0, '127.0.0.1');
await once(stub, 'listening');
const { port } = stub.address();
await new Promise(resolve => stub.close(resolve));
const base = 'http://127.0.0.1:' + port;
const env = {
    ...process.env,
    SINGROOM_PORT: String(port),
    SINGROOM_AUTO_EXIT: '0',
    SINGROOM_LOCAL_ONLY: '1',
    SINGROOM_UPDATE_QUIET: '1',
    ...(github ? { NODE_OPTIONS: '--import=' + pathToFileURL(preload).href } : {}),
};
delete env.SINGROOM_USER_DATA;
delete env.SINGROOM_DATA_FILE;
async function read(pathname) {
    const response = await fetch(base + pathname, { signal: AbortSignal.timeout(4000) });
    assert.ok(response.ok, 'Failed to read ' + pathname);
    return response.json();
}
function stopFixtureProcesses() {
    if (process.platform !== 'win32') return;
    const ids = execFileSync('powershell.exe', [
        '-NoProfile', '-NonInteractive', '-Command',
        `Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
            Where-Object ExecutablePath -eq $env:SINGROOM_TEST_NODE |
            Select-Object -ExpandProperty ProcessId`,
    ], {
        encoding: 'utf8', windowsHide: true,
        env: { ...env, SINGROOM_TEST_NODE: node },
    }).trim();
    for (const pid of ids.split(/\s+/).filter(Boolean).map(Number)) {
        try { process.kill(pid); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    }
}

// Old packages may ignore local-only mode. Reuse the development executable for that server.
const server = spawn(process.execPath, ['server.mjs'], {
    cwd: app, env, windowsHide: true, stdio: 'ignore',
});
let browser, newPid;
try {
    for (let attempt = 0; ; attempt++) {
        if (server.exitCode !== null || attempt === 120) throw Error('Previous version failed to start');
        const status = await read('/api/version').catch(() => null);
        if (status) {
            assert.equal(status.version, old.manifest.version);
            break;
        }
        await new Promise(resolve => setTimeout(resolve, 500));
    }
    browser = await chromium.launch({ channel: 'msedge', headless: true });
    const page = await browser.newPage({ viewport: { width: 1280, height: 880 } });
    await page.goto(base);
    await page.click('#settings');
    const form = page.locator('#updateZip');
    const index = await form.evaluate(el =>
        [...document.querySelectorAll('.settings-content > .settings-section')]
            .indexOf(el.closest('.settings-section')));
    assert.ok(index >= 0);
    await page.locator('.settings-sidebar button').nth(index).click();
    if (github) {
        await page.click('#updateGitHubCheck');
        await page.locator('#updateGitHubDetails').waitFor({ state: 'visible' });
        assert.match(await page.locator('#updateGitHubDetails').innerText(), /MiB/);
        await page.click('#updateGitHubDownload');
    } else {
        await form.setInputFiles(next);
        await page.check('#updateAutoApply');
        await page.click('#updateInspect');
    }
    const accepted = page.waitForResponse(response =>
        response.url().endsWith('/api/update/apply') && response.status() === 202,
    { timeout: 120000 });
    await page.click('#menuConfirmYes');
    await accepted;
    let last;
    for (let attempt = 0; attempt < 180; attempt++) {
        const status = await read('/api/update/status').catch(() => null);
        last = status?.last ?? last;
        if (last?.state === 'error') throw Error(last.error);
        if (last?.state === 'success' && status?.version === version) break;
        await new Promise(resolve => setTimeout(resolve, 1000));
    }
    assert.equal(last?.state, 'success');
    assert.equal((await read('/api/version')).version, version);
    newPid = (await read('/api/version')).processId;
    assert.ok(Number.isInteger(newPid) && newPid !== server.pid);
    assert.equal(recoverUpdate(install), 'clean');

    await page.waitForSelector('.intro-dialog[open]', { timeout: 25000 });
    assert.match(await page.locator('.intro-dialog h2').innerText(), new RegExp(version.replaceAll('.', '\\.')));
    await page.click('[data-intro=dismiss]');
    await page.waitForFunction(async expected =>
        (await (await fetch('/api/library')).json()).settings.seenReleaseVersion === expected,
    version);
    await page.reload();
    assert.equal(await page.locator('.intro-dialog[open]').count(), 0);
    const saved = await read('/api/library');
    assert.equal(saved.songs[0].title, song.title);
    assert.equal(saved.songs[0].lyricText, song.lyricText);
    assert.equal(saved.songs[0].cues[0].part, 'spade');
    assert.equal(saved.songs[0].cues[0].lane, 1);
    assert.equal(saved.songs[0].notes[0].midi, 57);
    assert.equal(saved.history[0].id, 'one');
    assert.deepEqual(saved.users.find(user => user.id === 'example').favorites, [song.id]);
    assert.equal(saved.settings.volume, 0.36);
    assert.equal(saved.settings.standbyBgms[0].volume, 0.45);
    assert.equal(saved.settings.resultBgm, song.url);
    assert.equal(await hashFile(media), hash);
    console.log('PASS Studio ' + (github ? 'signed GitHub download' : 'ZIP inspection') +
        ', apply and restart, release notes, saved data');
} finally {
    if (browser) await browser.close();
    if (server.exitCode === null) server.kill();
    if (process.platform === 'win32') stopFixtureProcesses();
    else if (newPid) process.kill(newPid);
    console.log('Isolated installation: ' + install);
}

