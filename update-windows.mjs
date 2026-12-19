// SPDX-License-Identifier: GPL-3.0-only
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { userRootFor } from './data-store.mjs';
export async function reopenApplication(
    root,
    { port, touchWindow = false },
    { start = spawn, platform = process.platform, exists = fs.existsSync, candidates } = {},
) {
    if (platform !== 'win32') throw Error('ウィンドウの自動再起動はWindowsで利用できます');
    const browsers = candidates || [
        path.join(
            process.env['ProgramFiles(x86)'] || 'C:/Program Files (x86)',
            'Microsoft/Edge/Application/msedge.exe',
        ),
        path.join(
            process.env.ProgramFiles || 'C:/Program Files',
            'Microsoft/Edge/Application/msedge.exe',
        ),
        path.join(
            process.env.ProgramFiles || 'C:/Program Files',
            'Google/Chrome/Application/chrome.exe',
        ),
    ];
    const browser = browsers.find(exists);
    if (!browser) throw Error('ウィンドウを開けませんでした。start.cmdを開いてください');
    const child = start(
        browser,
        [
            '--user-data-dir=' + path.join(userRootFor(root), 'data/browser-profile'),
            '--no-first-run',
            '--app=http://localhost:' + port + (touchWindow ? '/?touch=1' : '/'),
        ],
        { cwd: root, detached: true, stdio: 'ignore' },
    );
    await new Promise((resolve, reject) => {
        child.once('spawn', resolve);
        child.once('error', reject);
    });
    child.unref();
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
