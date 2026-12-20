// SPDX-License-Identifier: GPL-3.0-only
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { inspectRelease, applyRelease, restoreRelease, completeUpdate } from './update-package.mjs';
import { userRootFor, prepareUserData } from './data-store.mjs';
import { reopenApplication } from './update-windows.mjs';
import { installDesktopLauncher } from './desktop-bootstrap.mjs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function runUpdate(
    config,
    {
        start = spawn,
        openWindow = reopenApplication,
        wait = async () => {
            const deadline = Date.now() + 90000;
            while (Date.now() < deadline) {
                try {
                    process.kill(config.pid, 0);
                } catch (e) {
                    if (e.code === 'ESRCH') return;
                    throw e;
                }
                await sleep(500);
            }
            throw Error('旧SINGROOMが終了しませんでした');
        },
    } = {},
) {
    const root = path.join(config.install, 'app'),
        backup = path.join(config.job, 'backup'),
        result = path.join(userRootFor(root), 'data/update-result.json');
    const write = (data) => {
        for (const file of new Set([result, path.join(root, 'data/update-result.json')])) {
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(
                file,
                JSON.stringify({ ...data, date: new Date().toISOString(), backup }, null, 2),
            );
        }
    };
    const restart = async (expected) => {
        const env = { ...process.env };
        delete env.SINGROOM_DATA_FILE;
        env.SINGROOM_PORT = String(config.port);
        env.SINGROOM_AUTO_EXIT = config.autoExit ? '1' : '0';
        const log = path.join(config.job, 'restart.log'),
            fd = fs.openSync(log, 'a');
        let child;
        try {
            child = start(path.join(root, 'runtime/node.exe'), [path.join(root, 'server.mjs')], {
                cwd: root,
                detached: true,
                windowsHide: true,
                stdio: ['ignore', fd, fd],
                env,
            });
        } finally {
            fs.closeSync(fd);
        }
        await new Promise((r, j) => {
            child.once('spawn', r);
            child.once('error', j);
        });
        child.unref();
        const deadline = Date.now() + 120000;
        while (Date.now() < deadline) {
            try {
                const r = await fetch('http://127.0.0.1:' + config.port + '/api/version', {
                    signal: AbortSignal.timeout(1500),
                });
                if (r.ok && child.exitCode === null) {
                    const status = await r.json();
                    if ((!status.processId || status.processId === child.pid) &&
                        (!expected || status.version === expected)) return;
                }
            } catch {}
            if (child.exitCode !== null) break;
            await sleep(500);
        }
        if (child.exitCode === null) {
            const closed = new Promise((r) => child.once('close', r));
            child.kill();
            await Promise.race([closed, sleep(5000)]);
        }
        throw Error('更新後のSINGROOMに接続できません。起動ログ: ' + log);
    };
    let restarted = false,
        applied = false,
        stopped = false;
    try {
        await wait();
        stopped = true;
        const release = await inspectRelease(config.stage);
        if (release.manifest.version !== config.version) throw Error('更新情報が変わっています');
        await applyRelease(release, config.install, backup, { protectRestart: true });
        applied = true;
        write({ state: 'migrating', version: config.version });
        prepareUserData(root, {
            onProgress: ({ directory }) =>
                write({ state: 'migrating', version: config.version, directory }),
        });
        write({ state: 'restarting', version: config.version });
        installDesktopLauncher(root);
        await restart(config.version);
        restarted = true;
        completeUpdate(config.install, backup);
        applied = false;
        write({ state: 'success', version: config.version });
        if (config.reopenWindow === true)
            try {
                await openWindow(root, {
                    port: config.port,
                    touchWindow: config.touchWindow === true,
                });
            } catch (e) {
                write({ state: 'success', version: config.version, warning: e.message });
            }
    } catch (e) {
        try {
            fs.writeFileSync(path.join(config.job, 'error.txt'), e.stack || e.message);
        } catch (logError) {
            console.error(logError.message);
        }
        // Never replace files under a live server or start a duplicate after a status write error.
        if (restarted) throw e;
        try {
            if (applied) {
                restoreRelease(config.install, backup);
                completeUpdate(config.install, backup);
            }
            if (fs.existsSync(path.join(config.install, '.singroom-update', 'pending.json')))
                throw Error('復元が完了していません。start.cmd から再試行してください。');
            write({ state: 'error', error: e.message, restored: stopped });
            if (stopped) await restart();
        } catch (restoreError) {
            write({
                state: 'error',
                error: e.message + ' / 復旧: ' + restoreError.message,
                restored: false,
            });
        }
    }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const config = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
    await runUpdate(config);
}
