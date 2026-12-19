// SPDX-License-Identifier: GPL-3.0-only
// Opens a Windows app window using an isolated copy and port.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractZip } from '../update-package.mjs';

assert.equal(process.platform, 'win32');
const root = fileURLToPath(new URL('../', import.meta.url));
const { version } = JSON.parse(fs.readFileSync(join(root, 'package.json')));
const archive = resolve(process.env.SINGROOM_TEST_RELEASE ||
    join(root, '..', 'SINGROOM-v' + version + '.zip'));
const temp = fs.mkdtempSync(join(tmpdir(), 'singroom-launch-'));
const stage = join(temp, 'archive');
await extractZip(archive, stage);
let install = join(temp, '新規 導入');
fs.renameSync(join(stage, 'SINGROOM'), install);
const app = join(install, 'app');
const legacyServer = fs.readFileSync(join(app, 'server.mjs'));
const asPackaged = process.argv.includes('--as-packaged');
if (!asPackaged) {
    for (const item of fs.readdirSync(root, { withFileTypes: true })) {
        if (item.isFile() && /\.(mjs|ps1|vbs|json)$/i.test(item.name) && !item.name.startsWith('test'))
            fs.copyFileSync(join(root, item.name), join(app, item.name));
    }
    fs.cpSync(join(root, 'public'), join(app, 'public'), { recursive: true });
}

const stub = createServer().listen(0, '127.0.0.1');
await once(stub, 'listening');
const { port } = stub.address();
await new Promise(resolve => stub.close(resolve));
const base = 'http://127.0.0.1:' + port;
const env = { ...process.env, SINGROOM_PORT: String(port), SINGROOM_LOCAL_ONLY: '1' };
delete env.SINGROOM_USER_DATA;
delete env.SINGROOM_DATA_FILE;
async function waitFor(check, description, timeout = 45000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
        const result = await check();
        if (result) return result;
        await new Promise(resolve => setTimeout(resolve, 300));
    }
    throw Error('Timed out: ' + description);
}
function browserFor(folder, stop = false) {
    const profile = join(folder, 'UserData/data/browser-profile');
    const script = `
        $profile = $env:SINGROOM_CHECK_PROFILE
        $profileArgument = '(?:^|\\s)"?--user-data-dir="?' + [regex]::Escape($profile) + '"?(?:\\s|$)'
        $browser = Get-CimInstance Win32_Process -Filter "Name = 'msedge.exe' OR Name = 'chrome.exe'" |
            Where-Object { $_.CommandLine -and $_.CommandLine -match $profileArgument -and
                $_.CommandLine -notmatch '--type=' }
        foreach ($entry in $browser) {
            $window = Get-Process -Id $entry.ProcessId -ErrorAction SilentlyContinue
            if ($window -and $env:SINGROOM_CHECK_STOP -eq 'yes') {
                if ($window.MainWindowHandle) { [void]$window.CloseMainWindow() }
                if (!$window.WaitForExit(1800)) {
                    Stop-Process -InputObject $window -ErrorAction Stop
                    if (!$window.WaitForExit(3000)) { throw "Test browser did not stop" }
                }
            } elseif ($window -and $window.MainWindowHandle) {
                Write-Output ($window.MainWindowTitle)
            }
        }
    `;
    return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
        encoding: 'utf8', windowsHide: true, timeout: 12000,
        env: { ...env, SINGROOM_CHECK_PROFILE: profile, SINGROOM_CHECK_STOP: stop ? 'yes' : 'no' },
    }).trim();
}
function nodeIn(folder) {
    const executable = join(folder, 'app/runtime/node.exe');
    const output = execFileSync('powershell.exe', [
        '-NoProfile', '-NonInteractive', '-Command',
        `Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
            Where-Object ExecutablePath -eq $env:SINGROOM_CHECK_NODE |
            Select-Object -ExpandProperty ProcessId`,
    ], {
        encoding: 'utf8', windowsHide: true, timeout: 12000,
        env: { ...env, SINGROOM_CHECK_NODE: executable },
    }).trim();
    return output ? output.split(/\s+/).map(Number) : [];
}
async function launch(folder, legacy = false) {
    try {
        execFileSync('cmd.exe', ['/d', '/c', 'call', join(folder, 'start.cmd')], {
            cwd: temp, env, windowsHide: true, stdio: 'ignore', timeout: 10000,
        });
        const status = await waitFor(async () => {
            const r = await fetch(base + '/api/version', { signal: AbortSignal.timeout(1000) })
                .catch(() => null);
            if (r?.ok) return r.json();
        }, 'server started by start.cmd');
        assert.equal(status.version, version);
        const nodes = nodeIn(folder);
        assert.equal(nodes.length, 1);
        assert.equal(status.processId, legacy ? undefined : nodes[0]);
        const title = await waitFor(() => {
            const windows = browserFor(folder);
            return /SINGROOM/i.test(windows) ? windows : null;
        }, 'SINGROOM window after page load');
        assert.equal(title.split(/\r?\n/).length, 1);
        const r = await fetch(base + '/api/library');
        assert.ok(r.ok);
        return r.json();
    } finally {
        try {
            browserFor(folder, true);
        } finally {
            for (const pid of nodeIn(folder)) {
                try { process.kill(pid); } catch (error) { if (error.code !== 'ESRCH') throw error; }
            }
        }
        await waitFor(async () => !(await fetch(base + '/api/version', {
            signal: AbortSignal.timeout(500),
        }).catch(() => null)), 'isolated server stops');
    }
}

const library = await launch(install);
assert.equal(library.settings.firstRunPending, true);
assert.equal(library.songs.length, 0);
console.log('PASS start.cmd initial setup and one app window on an alternate port');

const pathToLibrary = join(install, 'UserData/data/library.json');
const saved = JSON.parse(fs.readFileSync(pathToLibrary));
saved.settings.firstRunPending = false;
saved.songs.push({ id: 'restore-song', title: '移動試験', type: 'file', url: '/media/sample.wav' });
fs.writeFileSync(pathToLibrary, JSON.stringify(saved));
const moved = join(temp, '別の場所へ 移動');
await waitFor(() => {
    try { fs.renameSync(install, moved); return true; }
    catch (error) {
        if (!['EBUSY', 'EACCES', 'EPERM'].includes(error.code)) throw error;
        return false;
    }
}, 'app and browser release the original path');
install = moved;
const reopened = await launch(install);
assert.equal(reopened.settings.firstRunPending, false);
assert.equal(reopened.songs[0].title, '移動試験');
console.log('PASS start.cmd after moving the folder, settings and song retained');


if (!asPackaged && !legacyServer.toString('utf8').includes('processId: process.pid')) {
    fs.writeFileSync(join(install, 'app/server.mjs'), legacyServer);
    await launch(install, true);
    console.log('PASS launcher can also open the previous server without a process ID in the API');
}
