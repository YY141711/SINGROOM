// SPDX-License-Identifier: GPL-3.0-only
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { atomicJSON, userRootFor } from './data-store.mjs';

const browserFile = root => path.join(userRootFor(root), 'data', 'browser.json');

function validatePreference(preference) {
    if (preference?.mode === 'default') return { mode: 'default' };
    if (!['chromium', 'firefox'].includes(preference?.mode) ||
        typeof preference.executable !== 'string' ||
        !/^[a-z]:[\\/][^\u0000-\u001f:*?"<>|]+\.exe$/i.test(preference.executable)) {
        throw Error('ブラウザーの種類と、.exe の絶対パスを確認してください。');
    }
    return { mode: preference.mode, executable: preference.executable };
}

export function readBrowserPreference(root) {
    const file = browserFile(root);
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
    return validatePreference(preference);
}

export function saveBrowserPreference(root, preference) {
    const file = browserFile(root);
    if (preference?.mode === 'auto') {
        fs.rmSync(file, { force: true });
        return;
    }
    const validated = validatePreference(preference);
    if (validated.executable && !fs.statSync(validated.executable, { throwIfNoEntry: false })?.isFile())
        throw Error('指定したブラウザーの .exe が見つかりません。');
    atomicJSON(file, validated);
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
    const preference = readBrowserPreference(root);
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

const launcherCommand = process.argv[2];
const launcherCommands = ['--open-browser', '--read-browser-preference', '--save-browser-preference'];
if (launcherCommands.includes(launcherCommand) && process.argv[1] &&
    path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const root = path.dirname(fileURLToPath(import.meta.url));
    try {
        if (launcherCommand === '--open-browser') {
            await reopenApplication(root, { port: Number(process.argv[3]) });
        } else if (launcherCommand === '--read-browser-preference') {
            console.log(JSON.stringify(readBrowserPreference(root)));
        } else {
            saveBrowserPreference(root, { mode: process.argv[3], executable: process.argv[4] });
        }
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
