// SPDX-License-Identifier: GPL-3.0-only
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';

export function installDesktopLauncher(app) {
    const bundle = path.join(app, 'desktop-launcher.json');
    if (process.platform !== 'win32' || !fs.existsSync(bundle)) return null;
    const executable = path.join(app, '..', 'SINGROOM.exe');
    if (!fs.existsSync(executable)) {
        const { image } = JSON.parse(fs.readFileSync(bundle, 'utf8'));
        fs.writeFileSync(executable, Buffer.from(image, 'base64'), { flag: 'wx' });
    }
    return executable;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const exe = installDesktopLauncher(path.dirname(fileURLToPath(import.meta.url)));
    if (exe && process.argv.includes('--launch')) {
        const child = spawn(exe, [], { detached: true, windowsHide: true, stdio: 'ignore' });
        await once(child, 'spawn');
        child.unref();
    }
}
