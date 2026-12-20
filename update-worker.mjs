// SPDX-License-Identifier: GPL-3.0-only
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { inspectRelease, applyRelease, restoreRelease, completeUpdate, hashFile } from './update-package.mjs';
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
        delete env.SINGROOM_DESKTOP_PID;
        env.SINGROOM_PORT = String(config.port);
        env.SINGROOM_AUTO_EXIT = config.autoExit || process.env.SINGROOM_DESKTOP_PID ? '1' : '0';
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
        await restart(config.version);
        restarted = true;
        let warning;
        if (process.platform === 'win32' && fs.existsSync(path.join(root, 'desktop-launcher.json'))) {
            try {
                const pid = Number(process.env.SINGROOM_DESKTOP_PID);
                if (Number.isSafeInteger(pid) && pid > 0)
                    execFileSync('powershell.exe', ['-NoProfile', '-Command',
                        '$p=Get-Process -Id $env:SINGROOM_UPGRADE_PID -ErrorAction SilentlyContinue;' +
                        'if ($p -and $p.Path -eq $env:SINGROOM_UPGRADE_EXE) { Stop-Process -InputObject $p -ErrorAction Stop; $p.WaitForExit(5000) | Out-Null }',
                    ], { windowsHide: true, timeout: 8000, env: { ...process.env,
                        SINGROOM_UPGRADE_PID: String(pid), SINGROOM_UPGRADE_EXE: path.join(config.install, 'SINGROOM.exe') } });
                installDesktopLauncher(root, { replace: true });
                const legacy = release.manifest.files.find(entry => entry.path === 'start.cmd');
                const cmd = path.join(config.install, 'start.cmd');
                if (legacy && fs.existsSync(cmd) && await hashFile(cmd) === legacy.sha256) fs.unlinkSync(cmd);
            } catch (error) {
                console.error('Desktop launcher refresh:', error.message);
                warning = '起動用EXEを更新できませんでした。SINGROOMを終了し、セットアップまたはポータブル版から起動用EXEを入れ直してください。';
            }
        }
        completeUpdate(config.install, backup);
        applied = false;
        write({ state: 'success', version: config.version, warning });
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
