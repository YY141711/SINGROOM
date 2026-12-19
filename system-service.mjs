// SPDX-License-Identifier: GPL-3.0-only
import { userRootFor } from './data-store.mjs';
import { setupStorage } from './setup-storage.mjs';
import { setupReadiness } from './setup-readiness.mjs';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { once } from 'node:events';
const run = promisify(execFile);
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { localRequest } from './room-service.mjs';
import { cacheSummary, clearCache, cacheProcessBusy } from './cache-service.mjs';
import { alignmentBusy } from './alignment-service.mjs';
import { aiScoringBusy } from './ai-scoring-service.mjs';
export const SETUPS = {
    alignment: 'setup-alignment.cmd',
    vocals: 'setup-vocals.cmd',
    melody: 'setup-melody.cmd',
    gpu: 'setup-gpu.cmd',
    whisperx: 'setup-whisperx.cmd',
    aiScoring: 'setup-ai-scoring.cmd',
};
const REMOVABLE = {
    alignment: ['stable-ts', 'SudachiPy', 'SudachiDict-core'],
    vocals: ['demucs'],
    melody: ['torchcrepe'],
    whisperx: ['whisperx'],
    gpu: ['torch', 'torchaudio'],
    aiScoring: ['pesto-pitch'],
};
const jobs = new Map();
let browserSettingsOpen = false;
export const systemBusy = () => [...jobs.values()].some((j) => j.state === 'running');
const send = (res, status, data) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(data));
};
export async function systemRoute(req, res, u, root, launch = spawn) {
    if (!u.pathname.startsWith('/api/system/')) return false;
    if (!localRequest(req)) {
        send(res, 403, { error: 'この操作はSINGROOMを起動したPCからのみ実行できます' });
        return true;
    }
    if (u.pathname === '/api/system/browser-settings' && req.method === 'POST') {
        if (process.platform !== 'win32') {
            send(res, 501, { error: 'ブラウザー選択画面はWindowsで開けます。' });
            return true;
        }
        if (browserSettingsOpen) {
            send(res, 409, { error: 'ブラウザーの設定画面はすでに開いています。' });
            return true;
        }
        browserSettingsOpen = true;
        try {
            // The request only opens a fixed local dialog. The dialog handles file selection and saves.
            const child = launch('powershell.exe', [
                '-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass',
                '-File', path.join(root, 'browser-settings.ps1'),
            ], {
                cwd: root,
                env: { ...process.env, SINGROOM_BROWSER_NODE: process.execPath },
                windowsHide: true,
                stdio: 'ignore',
            });
            const [code] = await once(child, 'close');
            if (code !== 0 && code !== 2) throw Error('Browser preferences did not close normally');
            send(res, 200, { saved: code === 0 });
        } catch {
            send(res, 503, { error: 'ブラウザーの設定画面を開けませんでした。' });
        } finally {
            browserSettingsOpen = false;
        }
        return true;
    }
    if (u.pathname === '/api/system/fonts' && req.method === 'GET') {
        if (process.platform !== 'win32') {
            send(res, 501, { error: 'Windowsでインストール済みフォントを検出できます。フォント名の手入力もできます。' });
            return true;
        }
        try {
            const { stdout } = await run('powershell.exe', [
                '-NoProfile', '-NonInteractive', '-Command',
                '[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); ' +
                'Add-Type -AssemblyName PresentationCore; ' +
                '@([Windows.Media.Fonts]::SystemFontFamilies | ForEach-Object Source | Sort-Object -Unique) | ConvertTo-Json -Compress',
            ], { windowsHide: true, timeout: 12000, maxBuffer: 256 * 1024 });
            const fonts = JSON.parse(stdout || '[]');
            const items = [...new Set([fonts].flat().filter(name =>
                typeof name === 'string' && name.trim() && name.length < 160))];
            send(res, 200, { items });
        } catch {
            send(res, 503, { error: 'フォントを読み込めませんでした。再試行するかフォント名を入力してください。' });
        }
        return true;
    }
    if (u.pathname === '/api/system/cache') {
        const busy = () =>
            alignmentBusy() ||
            [...jobs.values()].some((j) => j.state === 'running') ||
            cacheProcessBusy(userRootFor(root));
        if (req.method === 'GET') {
            send(res, 200, { items: cacheSummary(userRootFor(root)), busy: busy() });
            return true;
        }
        if (req.method === 'POST') {
            let body = '';
            for await (const chunk of req) {
                body += chunk;
                if (body.length > 1024) throw Error('入力が長すぎます');
            }
            if (busy()) {
                send(res, 409, { error: '解析・セットアップ・転送が終わってから削除してください' });
                return true;
            }
            const { kind } = JSON.parse(body);
            clearCache(userRootFor(root), kind);
            send(res, 200, { ok: true });
            return true;
        }
    }
    if (u.pathname === '/api/system/setup' && req.method === 'GET') {
        send(res, 200, {
            setups: SETUPS,
            windows: process.platform === 'win32',
            installed: await setupReadiness(root),
        });
        return true;
    }
    if (u.pathname === '/api/system/setup-storage' && req.method === 'GET') {
        send(res, 200, await setupStorage(root));
        return true;
    }
    if (u.pathname.startsWith('/api/system/setup/') && req.method === 'GET') {
        const job = jobs.get(u.pathname.split('/').at(-1));
        send(res, job ? 200 : 404, job || { error: 'セットアップが見つかりません' });
        return true;
    }
    if (u.pathname === '/api/system/setup' && req.method === 'POST') {
        let body = '';
        for await (const c of req) {
            body += c;
            if (body.length > 1024) throw Error('入力が長すぎます');
        }
        const { kind } = JSON.parse(body),
            file = Object.hasOwn(SETUPS, kind) ? SETUPS[kind] : null;
        if (!file || !fs.existsSync(path.join(root, file)))
            throw Error('セットアップを確認してください');
        if (process.platform !== 'win32') throw Error('このセットアップ起動はWindows用です');
        if (aiScoringBusy() || alignmentBusy())
            throw Error('解析が終わってからセットアップしてください');
        if ([...jobs.values()].some((j) => j.state === 'running'))
            throw Error('別のセットアップが実行中です');
        const id = randomUUID(),
            job = { id, kind, state: 'running' };
        jobs.set(id, job);
        // Whitelisted filenames only. Quote PowerShell literals separately from cmd arguments.
        const literal = (s) => "'" + s.replaceAll("'", "''") + "'";
        const command =
            '$p = Start-Process -FilePath $env:ComSpec -ArgumentList ' +
            literal('/d /c ""' + path.join(root, file) + '""') +
            ' -WorkingDirectory ' +
            literal(root) +
            ' -WindowStyle Normal -PassThru -Wait; exit $p.ExitCode';
        const child = launch('powershell.exe', ['-NoProfile', '-Command', command], {
            windowsHide: true,
            cwd: root,
            stdio: 'ignore',
        });
        child.once('error', (e) => {
            job.state = 'error';
            job.error = e.message;
        });
        child.once('close', (code) => {
            if (job.state === 'error') return;
            job.state = code === 0 ? 'closed' : 'error';
            job.exitCode = code;
            if (code !== 0)
                job.error =
                    'セットアップが正常に終了しませんでした。コマンドプロンプトの表示を確認してください';
        });
        send(res, 202, { id });
        return true;
    }
    if (u.pathname === '/api/system/setup-remove' && req.method === 'POST') {
        let body = '';
        for await (const chunk of req) {
            body += chunk;
            if (body.length > 1024) throw Error('Invalid input');
        }
        const { kind } = JSON.parse(body);
        if (!Object.hasOwn(REMOVABLE, kind)) throw Error('Unknown setup');
        if (alignmentBusy() || systemBusy() || cacheProcessBusy(userRootFor(root)))
            throw Error('解析またはセットアップの終了を待ってください');
        const python = path.join(root, 'runtime/python/python.exe');
        if (!fs.existsSync(python)) throw Error('解析環境がありません');
        const id = randomUUID(),
            job = { id, kind, state: 'running' };
        jobs.set(id, job);
        const child = launch(python, ['-m', 'pip', 'uninstall', '--yes', ...REMOVABLE[kind]], {
            windowsHide: true,
            cwd: root,
            stdio: ['ignore', 'ignore', 'pipe'],
        });
        let detail = '';
        child.stderr?.on('data', (chunk) => {
            detail = (detail + chunk).slice(-2000);
        });
        child.once('error', (error) => {
            job.state = 'error';
            job.error = error.message;
        });
        child.once('close', (code) => {
            if (job.state !== 'running') return;
            job.state = code === 0 ? 'closed' : 'error';
            if (code !== 0) job.error = detail || '削除に失敗しました';
        });
        send(res, 202, { id });
        return true;
    }
    send(res, 405, { error: 'Method not allowed' });
    return true;
}
