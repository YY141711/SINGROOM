// SPDX-License-Identifier: GPL-3.0-only
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { userRootFor } from './data-store.mjs';
function browserPreference(file) {
    let contents;
    try {
        contents = fs.readFileSync(file, 'utf8');
    } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
    }
    let preference;
    try {
        preference = JSON.parse(contents.replace(/^\uFEFF/, ''));
    } catch {
        throw Error('browser.json のJSON形式を確認してください。');
    }
    if (preference?.mode === 'default') return preference;
    if (!['chromium', 'firefox'].includes(preference?.mode) ||
        typeof preference.executable !== 'string' ||
        !/^[a-z]:[\\/][^\u0000-\u001f:*?"<>|]+\.exe$/i.test(preference.executable)) {
        throw Error('browser.json に chromium または firefox と、ブラウザーの .exe の絶対パスを指定してください。');
    }
    return preference;
}

async function openWindowsDefault(url) {
    const child = spawn('powershell.exe', [
        '-NoProfile', '-NonInteractive', '-Command',
        "try { Start-Process -FilePath $env:SINGROOM_OPEN_URL -ErrorAction Stop } catch { exit 1 }",
    ], {
        env: { ...process.env, SINGROOM_OPEN_URL: url },
        windowsHide: true,
        stdio: 'ignore',
    });
    const [code] = await once(child, 'close');
    if (code !== 0) throw Error('既定ブラウザーを開けませんでした。WindowsでHTTPの既定ブラウザーを設定してください。');
}

function automaticBrowsers() {
    const directories = [
        process.env['ProgramFiles(x86)'] || 'C:/Program Files (x86)',
        process.env.ProgramFiles || 'C:/Program Files',
        process.env.LOCALAPPDATA,
    ].filter(Boolean);
    return ['Microsoft/Edge/Application/msedge.exe', 'Google/Chrome/Application/chrome.exe']
        .flatMap(executable => directories.map(directory => path.join(directory, executable)));
}

export async function reopenApplication(
    root,
    { port, touchWindow = false },
    {
        start = spawn,
        platform = process.platform,
        exists = fs.existsSync,
        candidates = automaticBrowsers(),
        openDefault = openWindowsDefault,
    } = {},
) {
    if (platform !== 'win32') throw Error('ウィンドウの自動起動はWindowsで利用できます');
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('起動ポートが無効です');
    const data = path.join(userRootFor(root), 'data');
    const preference = browserPreference(path.join(data, 'browser.json'));
    const url = 'http://localhost:' + port + (touchWindow ? '/?touch=1' : '/');

    if (preference?.mode === 'default') return openDefault(url);
    const browser = preference ? preference.executable : candidates.find(exists);
    if (!browser || (preference && !exists(browser))) return openDefault(url);

    let args;
    if (preference?.mode === 'firefox') {
        args = ['--new-window', url];
    } else {
        // Keep each explicitly chosen Chromium browser out of other browsers' profiles.
        const profile = preference
            ? 'browser-profile-' + createHash('sha256').update(path.win32.normalize(browser).toLowerCase())
                .digest('hex').slice(0, 16)
            : 'browser-profile';
        args = ['--user-data-dir=' + path.join(data, profile), '--no-first-run', '--app=' + url];
    }
    const child = start(browser, args, { cwd: root, detached: true, stdio: 'ignore' });
    await once(child, 'spawn');
    child.unref();
}

if (process.argv[2] === '--open-browser' && process.argv[1] &&
    path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    try {
        await reopenApplication(path.dirname(fileURLToPath(import.meta.url)), {
            port: Number(process.argv[3]),
        });
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
}

export function notifyUpdateComplete({
    platform = process.platform,
    start = spawn,
    quiet = process.env.SINGROOM_UPDATE_QUIET === '1',
} = {}) {
    if (platform !== 'win32' || quiet) return;
    const child = start('powershell.exe', [
        '-NoProfile', '-NonInteractive', '-Command',
        'Add-Type -AssemblyName System; [System.Media.SystemSounds]::Asterisk.Play(); Start-Sleep -Milliseconds 850',
    ], { detached: true, windowsHide: true, stdio: 'ignore' });
    child.on('error', error => console.warn('Update notification:', error.message));
    child.unref();
}
