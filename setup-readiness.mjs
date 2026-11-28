// SPDX-License-Identifier: GPL-3.0-only
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
export async function setupReadiness(root) {
    const python = path.join(root, 'runtime/python/python.exe');
    if (!fs.existsSync(python)) return {};
    const code =
        "import importlib.util as u, importlib.metadata as m, json; has=lambda n:u.find_spec(n) is not None; print(json.dumps(dict(alignment=all(has(n) for n in ['sudachipy','stable_whisper','torch','imageio_ffmpeg']),vocals=has('demucs'),melody=has('torchcrepe'),whisperx=has('whisperx'),aiScoring=all(has(n) for n in ['pesto','torch','torchaudio','imageio_ffmpeg']) and m.version('pesto-pitch')=='2.0.1',gpu=has('torch') and '+cu' in m.version('torch'))))";
    return new Promise((resolve) => {
        const child = spawn(python, ['-c', code], {
            windowsHide: true,
            stdio: ['ignore', 'pipe', 'ignore'],
        });
        let output = '',
            done = false;
        const finish = (result) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            resolve(result);
        };
        const timer = setTimeout(() => {
            child.kill();
            finish({});
        }, 8000);
        child.stdout.on('data', (chunk) => {
            output += chunk;
            if (output.length > 16384) {
                child.kill();
                finish({});
            }
        });
        child.once('error', () => finish({}));
        child.once('close', (code) => {
            try {
                finish(code === 0 ? JSON.parse(output) : {});
            } catch {
                finish({});
            }
        });
    });
}
