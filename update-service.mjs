// SPDX-License-Identifier: GPL-3.0-only
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { localRequest } from './room-service.mjs';
import { cacheProcessBusy } from './cache-service.mjs';
import { alignmentBusy } from './alignment-service.mjs';
import { systemBusy } from './system-service.mjs';
import { extractZip, inspectRelease, newerVersion, safeTarget } from './update-package.mjs';
import { userRootFor } from './data-store.mjs';
import { notifyUpdateComplete } from './update-windows.mjs';
const send = (r, s, d) => {
    r.writeHead(s, { 'Content-Type': 'application/json' });
    r.end(JSON.stringify(d));
};
const sessions = new Map();
let receiving = false,
    committing = false;
export const updateBusy = () => receiving || committing;
function readUpdateResult(root) {
    for (const base of new Set([userRootFor(root), root])) {
        try {
            return JSON.parse(fs.readFileSync(path.join(base, 'data/update-result.json'), 'utf8'));
        } catch {}
    }
    return null;
}

export async function watchUpdateCompletion(
    root,
    version,
    { read = readUpdateResult, notify = notifyUpdateComplete, pause = delay } = {},
) {
    const initial = read(root);
    if (initial?.state !== 'restarting' || initial.version !== version) return;
    // The previous version owns the update. Its worker commits after this server answers.
    for (let attempt = 0; attempt < 120; attempt++) {
        await pause(250);
        const result = read(root);
        if (!result) continue;
        if (result.version !== version || result.backup !== initial.backup) return;
        if (result.state === 'success') {
            notify();
            return;
        }
        if (result.state !== 'restarting') return;
    }
}

export async function updateRoute(
    req,
    res,
    u,
    { root, port, roomState = () => null, shutdown = () => process.exit(0), launch = spawn },
) {
    if (!u.pathname.startsWith('/api/update')) return false;
    if (!localRequest(req)) {
        send(res, 403, { error: '更新はSINGROOMを起動したPCで操作してください' });
        return true;
    }
    const install = path.dirname(root),
        version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
    const layout =
        path.basename(root).toLowerCase() === 'app' &&
        fs.existsSync(path.join(install, 'start.cmd'));
    if (u.pathname === '/api/update/status' && req.method === 'GET') {
        send(res, 200, { version, layout, busy: updateBusy(), last: readUpdateResult(root) });
        return true;
    }
    const busy = () =>
        alignmentBusy() ||
        systemBusy() ||
        cacheProcessBusy(userRootFor(root)) ||
        !['idle', undefined].includes(roomState()?.phase) ||
        Boolean(roomState()?.queue?.length);
    if (u.pathname === '/api/update/inspect' && req.method === 'POST') {
        if (!layout)
            throw Error('旧構成の環境は、先にデータ移行ツールで新しい構成へ移行してください');
        if (receiving || committing || busy()) {
            send(res, 409, {
                error: '演奏・予約・解析・セットアップ・転送を終えてから更新してください',
            });
            return true;
        }
        receiving = true;
        const id = randomUUID(),
            job = safeTarget(install, '.singroom-update/' + id);
        fs.mkdirSync(job, { recursive: true });
        try {
            const file = path.join(job, 'package.zip');
            let bytes = 0;
            await pipeline(
                req,
                new Transform({
                    transform(chunk, _, cb) {
                        bytes += chunk.length;
                        cb(bytes > 2 * 1024 ** 3 ? Error('更新ZIPは2GBまでです') : null, chunk);
                    },
                }),
                fs.createWriteStream(file, { flags: 'wx' }),
            );
            await extractZip(file, path.join(job, 'stage'), { maxBytes: 4 * 1024 ** 3 });
            const release = await inspectRelease(path.join(job, 'stage'));
            if (!newerVersion(release.manifest.version, version))
                throw Error('現在より新しいバージョンのZIPを選択してください');
            sessions.set(id, { id, job, release, version, created: Date.now() });
            send(res, 200, {
                id,
                currentVersion: version,
                version: release.manifest.version,
                files: release.manifest.files.length,
                bytes,
                preserves: [
                    '曲・ユーザー・履歴・設定',
                    '動画・音源・UST/MIDI・背景素材',
                    '導入済みPython・モデル・解析キャッシュ',
                ],
                backup: '更新前の本体は .singroom-update 内にバックアップされます',
            });
        } catch (e) {
            fs.writeFileSync(path.join(job, 'error.txt'), e.message);
            throw e;
        } finally {
            receiving = false;
        }
        return true;
    }
    if (u.pathname === '/api/update/apply' && req.method === 'POST') {
        let raw = '';
        for await (const b of req) {
            raw += b;
            if (raw.length > 2048) throw Error('入力が長すぎます');
        }
        const { id, reopenWindow = false, touchWindow = false } = JSON.parse(raw),
            s = sessions.get(id);
        if (typeof reopenWindow !== 'boolean' || typeof touchWindow !== 'boolean')
            throw Error('ウィンドウ再起動の指定が不正です');
        if (!s || Date.now() - s.created > 3600000) throw Error('更新ZIPをもう一度選んでください');
        if (committing || receiving || busy()) {
            send(res, 409, { error: '実行中の処理を終えてから更新してください' });
            return true;
        }
        if (!layout || process.env.SINGROOM_DATA_FILE)
            throw Error('テスト環境・旧構成からは自動更新できません');
        committing = true;
        try {
            // Recheck after confirmation; uploaded ZIPs cannot write directly into this installation.
            const release = await inspectRelease(path.join(s.job, 'stage'));
            const config = {
                install,
                stage: path.join(s.job, 'stage'),
                job: s.job,
                pid: process.pid,
                port,
                autoExit: process.env.SINGROOM_AUTO_EXIT === '1',
                version: release.manifest.version,
                reopenWindow,
                touchWindow,
            };
            const configFile = path.join(s.job, 'config.json');
            fs.writeFileSync(configFile, JSON.stringify(config));
            const child = launch(
                path.join(release.base, 'app/runtime/node.exe'),
                [path.join(release.base, 'app/update-worker.mjs'), configFile],
                { cwd: s.job, detached: true, windowsHide: true, stdio: 'ignore' },
            );
            await new Promise((resolve, reject) => {
                child.once('spawn', resolve);
                child.once('error', reject);
            });
            child.unref();
            committing = true;
            sessions.delete(id);
            send(res, 202, {
                ok: true,
                version: config.version,
                message: '更新して再接続します。ブラウザーを閉じずにお待ちください。',
            });
            setTimeout(shutdown, 500).unref();
            return true;
        } catch (e) {
            committing = false;
            throw e;
        }
    }
    send(res, 405, { error: 'Method not allowed' });
    return true;
}
