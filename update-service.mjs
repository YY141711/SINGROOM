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
import { atomicJSON, userRootFor } from './data-store.mjs';
import { notifyUpdateComplete } from './update-windows.mjs';
import { checkGitHubUpdate, downloadGitHubUpdate } from './github-update.mjs';
import { assertOfficialSignature, releaseManifestBytes } from './update-signature.mjs';
const send = (r, s, d) => {
    r.writeHead(s, { 'Content-Type': 'application/json' });
    r.end(JSON.stringify(d));
};
const sessions = new Map();
let onlineRelease = null;
let onlineProgress = null;
let checking = false;
let lastAutomatic = 0;
let receiving = false,
    committing = false;
export const updateBusy = () => receiving || committing;
const scheduleFile = root => path.join(userRootFor(root), 'data', 'update-preferences.json');
function schedule(root) {
    try { return JSON.parse(fs.readFileSync(scheduleFile(root), 'utf8')); }
    catch { return { enabled: false, unit: 'startup', amount: 1 }; }
}
function offer(root) {
    const release = onlineRelease?.root === root && onlineRelease.release;
    if (!release || release.expiresAt <= Date.now()) return null;
    return { version: release.version, size: release.size, notes: release.notes };
}
export function startScheduledUpdateChecks(root, version) {
    if (path.basename(root).toLowerCase() !== 'app') return;
    const tick = async () => {
        const { enabled, unit, amount } = schedule(root);
        if (!enabled || checking || updateBusy()) return;
        const interval = unit === 'startup' ? Infinity : amount * (unit === 'hours' ? 3600000 : 60000);
        if (lastAutomatic && Date.now() - lastAutomatic < interval) return;
        lastAutomatic = Date.now();
        checking = true;
        try {
            const release = await checkGitHubUpdate(version);
            onlineRelease = release ? { root, release, checkedAt: Date.now() } : null;
        } catch {} finally { checking = false; }
    };
    void tick();
    setInterval(tick, 15000).unref();
}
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
    {
        root, port, roomState = () => null, shutdown = () => process.exit(0), launch = spawn,
        githubCheck = checkGitHubUpdate, githubDownload = downloadGitHubUpdate, signingKey,
    },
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
        (fs.existsSync(path.join(install, 'SINGROOM.exe')) || fs.existsSync(path.join(install, 'start.cmd')));
    if (u.pathname === '/api/update/status' && req.method === 'GET') {
        send(res, 200, { version, layout, busy: updateBusy(), last: readUpdateResult(root),
            onlineProgress, schedule: schedule(root), offer: offer(root) });
        return true;
    }
    if (u.pathname === '/api/update/schedule' && req.method === 'POST') {
        if (!layout) throw Error('Windows配布版で設定できます。');
        let raw = '';
        for await (const chunk of req) {
            raw += chunk;
            if (raw.length > 1024) throw Error('設定が長すぎます。');
        }
        const { enabled, unit, amount } = JSON.parse(raw);
        if (typeof enabled !== 'boolean' || !['startup', 'minutes', 'hours'].includes(unit) ||
            !Number.isInteger(amount) || amount < 1 || amount > (unit === 'hours' ? 168 : 1440))
            throw Error('更新を確認する間隔を指定してください。');
        atomicJSON(scheduleFile(root), { enabled, unit, amount });
        lastAutomatic = 0;
        send(res, 200, { ok: true });
        return true;
    }
    const busy = () =>
        alignmentBusy() ||
        systemBusy() ||
        cacheProcessBusy(userRootFor(root)) ||
        !['idle', undefined].includes(roomState()?.phase) ||
        Boolean(roomState()?.queue?.length);
    if (u.pathname === '/api/update/github/check' && req.method === 'POST') {
        if (!layout) throw Error('GitHub更新はWindows配布版から利用できます。');
        if (checking || updateBusy()) {
            send(res, 409, { error: '更新の確認または準備が進行中です。' });
            return true;
        }
        checking = true;
        onlineRelease = null;
        try {
            const release = await githubCheck(version);
            if (release) onlineRelease = { root, release, checkedAt: Date.now() };
            send(res, 200, {
                update: release ? { version: release.version, size: release.size, notes: release.notes } : null,
            });
        } finally {
            checking = false;
        }
        return true;
    }
    const download = u.pathname === '/api/update/github/download';
    if ((u.pathname === '/api/update/inspect' || download) && req.method === 'POST') {
        if (!layout)
            throw Error('旧構成の環境は、先にデータ移行ツールで新しい構成へ移行してください');
        if (receiving || committing || busy()) {
            send(res, 409, {
                error: '演奏・予約・解析・セットアップ・転送を終えてから更新してください',
            });
            return true;
        }
        const remote = download ? onlineRelease : null;
        if (download && (checking || remote?.root !== root || remote.release.expiresAt <= Date.now()))
            throw Error('先にGitHubの更新を確認してください。');
        receiving = true;
        const id = randomUUID(),
            job = safeTarget(install, '.singroom-update/' + id);
        try {
            fs.mkdirSync(job, { recursive: true });
            const file = path.join(job, 'package.zip');
            let bytes = 0;
            if (remote) {
                const volume = fs.statfsSync(install);
                if (volume.bavail * volume.bsize < remote.release.size * 3)
                    throw Error('更新用の空き容量が不足しています。');
                onlineProgress = { phase: 'download', bytes, total: remote.release.size };
                await githubDownload(remote.release, file, count => {
                    bytes = count;
                    onlineProgress.bytes = count;
                });
                onlineProgress.phase = 'verify';
            } else {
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
            }
            await extractZip(file, path.join(job, 'stage'), { maxBytes: 4 * 1024 ** 3 });
            const release = await inspectRelease(path.join(job, 'stage'));
            verifyRelease(release, signingKey);
            if (remote && release.manifest.version !== remote.release.version)
                throw Error('更新ZIPのバージョンが公式の更新情報と一致しません。');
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
            if (fs.existsSync(job)) {
                if (remote) {
                    fs.rmSync(path.join(job, 'package.zip'), { force: true });
                    fs.rmSync(path.join(job, 'stage'), { recursive: true, force: true });
                }
                fs.writeFileSync(path.join(job, 'error.txt'), e.message);
            }
            throw e;
        } finally {
            onlineProgress = null;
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
            verifyRelease(release, signingKey);
            if (s.release.manifest.version !== release.manifest.version)
                throw Error('検査済みの更新ZIPが変更されました。もう一度選択してください。');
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

function verifyRelease({ manifest }, key) {
    if (manifest.signature || manifest.version === '3.18.0' || newerVersion(manifest.version, '3.18.0'))
        assertOfficialSignature(releaseManifestBytes(manifest), manifest.signature, key);
}
