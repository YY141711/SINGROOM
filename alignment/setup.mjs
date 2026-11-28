// SPDX-License-Identifier: GPL-3.0-only
import { userRootFor } from '../data-store.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createHash } from 'node:crypto';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
    runtime = path.join(root, 'runtime/python'),
    cache = path.join(userRootFor(root), 'cache/setup');
fs.mkdirSync(runtime, { recursive: true });
fs.mkdirSync(cache, { recursive: true });
const lock = path.join(userRootFor(root), 'runtime/setup.lock');
fs.mkdirSync(path.dirname(lock), { recursive: true });
if (fs.existsSync(lock)) {
    try {
        const saved = JSON.parse(fs.readFileSync(lock));
        process.kill(saved.pid, 0);
        throw Error('Another setup is running.');
    } catch (e) {
        if (e.code !== 'ESRCH') throw e;
    }
}
fs.writeFileSync(lock, JSON.stringify({ pid: process.pid }));
process.on('exit', () => {
    try {
        fs.rmSync(lock, { force: true });
    } catch {}
});
const env = {
    ...process.env,
    PYTHONUTF8: '1',
    PYTHONIOENCODING: 'utf-8',
    SINGROOM_USER_DATA: userRootFor(root),
    PIP_DISABLE_PIP_VERSION_CHECK: '1',
    PIP_CACHE_DIR: path.join(userRootFor(root), 'cache/pip'),
    TEMP: cache,
    TMP: cache,
};
const bootstrap = JSON.parse(fs.readFileSync(path.join(root, 'alignment/bootstrap-lock.json')));
async function run(exe, args) {
    await new Promise((resolve, reject) => {
        const child = spawn(exe, args, { cwd: root, env, stdio: 'inherit', windowsHide: true });
        child.on('error', reject);
        child.on('close', (code) =>
            code === 0
                ? resolve()
                : reject(Error('Command failed: ' + exe + ' (exit ' + code + ')')),
        );
    });
}
async function download(item, file) {
    console.log('Download: ' + item.url);
    const response = await fetch(item.url);
    console.log(
        'Download size: ' +
            (response.headers.get('content-length')
                ? Math.ceil(Number(response.headers.get('content-length')) / 1024 / 1024) + ' MB'
                : 'unknown; see download progress'),
    );
    if (!response.ok) throw Error('Download failed: ' + response.status);
    await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(file));
    const hash = createHash('sha256');
    for await (const b of fs.createReadStream(file)) hash.update(b);
    if (hash.digest('hex') !== item.sha256) {
        fs.rmSync(file, { force: true });
        throw Error('Bootstrap SHA-256 mismatch. Installation stopped.');
    }
}
try {
    const mode = process.argv[2] || 'cpu';
    if (!['cpu', 'gpu', 'whisperx', 'demucs', 'melody', 'ai-scoring'].includes(mode))
        throw Error('Usage: setup.mjs [cpu|gpu|whisperx|demucs|melody|ai-scoring]');
    const python = path.join(runtime, 'python.exe');
    if (!fs.existsSync(python)) {
        const archive = path.join(cache, 'python.zip');
        await download(bootstrap.python, archive);
        await run('tar.exe', ['-xf', archive, '-C', runtime]);
        fs.writeFileSync(
            path.join(runtime, 'python312._pth'),
            'python312.zip\n.\nLib/site-packages\n../../alignment\nimport site\n',
        );
    }
    if (!fs.existsSync(path.join(runtime, 'Lib/site-packages/pip'))) {
        const wheel = path.join(cache, 'pip-' + bootstrap.pip.version + '-py3-none-any.whl');
        await download(bootstrap.pip, wheel);
        await run(python, [
            '-c',
            "import sys,runpy;wheel=sys.argv[1];sys.path.insert(0,wheel);sys.argv=['pip','install','--no-index','--no-deps','--no-warn-script-location',wheel];runpy.run_module('pip',run_name='__main__')",
            wheel,
        ]);
    }
    if (['cpu', 'gpu'].includes(mode)) {
        console.log(
            mode === 'gpu'
                ? 'Installing CUDA 12.8 PyTorch. A compatible NVIDIA driver is required.'
                : 'Installing CPU PyTorch.',
        );
        const build = mode === 'gpu' ? 'cu128' : 'cpu';
        await run(python, [
            '-m',
            'pip',
            'install',
            '--upgrade',
            'torch==2.8.0+' + build,
            'torchaudio==2.8.0+' + build,
            '--index-url',
            'https://download.pytorch.org/whl/' + build,
            '--no-warn-script-location',
        ]);
        await run(python, [
            '-m',
            'pip',
            'install',
            '-r',
            path.join(root, 'alignment/requirements.txt'),
            '--no-warn-script-location',
        ]);
    } else {
        if (
            !fs.existsSync(path.join(runtime, 'Lib/site-packages/torch')) ||
            !fs.existsSync(path.join(runtime, 'Lib/site-packages/torchaudio')) ||
            (mode !== 'ai-scoring' &&
                !fs.existsSync(path.join(runtime, 'Lib/site-packages/stable_whisper')))
        ) {
            await run(python, [
                '-m',
                'pip',
                'install',
                'torch==2.8.0+cpu',
                'torchaudio==2.8.0+cpu',
                '--index-url',
                'https://download.pytorch.org/whl/cpu',
                '--no-warn-script-location',
            ]);
            if (mode !== 'ai-scoring')
                await run(python, [
                    '-m',
                    'pip',
                    'install',
                    '-r',
                    path.join(root, 'alignment/requirements.txt'),
                    '--no-warn-script-location',
                ]);
        }
        await run(python, [
            '-m',
            'pip',
            'install',
            '-r',
            path.join(root, 'alignment/requirements-' + mode + '.txt'),
            '--no-warn-script-location',
        ]);
    }
    console.log(
        'Setup complete. Local lyrics and audio only. Models are optional user-installed components; see MODEL-LICENSES.md before analysis.',
    );
} catch (e) {
    console.error(e.message);
    process.exitCode = 1;
}
