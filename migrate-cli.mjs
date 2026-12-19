// SPDX-License-Identifier: GPL-3.0-only
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { extractZip, inspectRelease, migrateLegacy } from './update-package.mjs';
const [oldZip, newZip, destination, statusFile] = process.argv.slice(2);
const write = (data) => {
    if (statusFile) fs.writeFileSync(statusFile, JSON.stringify(data));
    console.log(JSON.stringify(data));
};
const parent = path.dirname(path.resolve(destination || '.')),
    job = path.join(parent, '.singroom-migration-' + randomUUID()),
    temporary = path.join(job, 'result');
try {
    if (
        !oldZip ||
        !newZip ||
        !destination ||
        !fs.statSync(oldZip).isFile() ||
        !fs.statSync(newZip).isFile()
    )
        throw Error('移行元ZIP、新しい配布ZIP、出力先を指定してください');
    if (fs.existsSync(destination))
        throw Error('出力先が既に存在します。新しいフォルダ名にしてください');
    fs.mkdirSync(job, { recursive: true });
    write({ state: 'running', message: '新しい配布ZIPを検査しています' });
    await extractZip(newZip, path.join(job, 'release'), { maxBytes: 4 * 1024 ** 3 });
    const release = await inspectRelease(path.join(job, 'release'));
    write({
        state: 'running',
        message: '旧環境のZIPを展開しています（素材・解析環境が大きい場合は時間がかかります）',
    });
    await extractZip(oldZip, path.join(job, 'legacy'), {
        onProgress: ({ files }) =>
            write({ state: 'running', message: '旧環境を展開中: ' + files + 'ファイル' }),
    });
    write({ state: 'running', message: '曲・ユーザー・履歴・素材・解析環境を移行しています' });
    const report = await migrateLegacy(path.join(job, 'legacy'), release, temporary, {
        onProgress: ({ files }) =>
            write({ state: 'running', message: 'データを移行中: ' + files + 'ファイル' }),
    });
    fs.renameSync(temporary, destination);
    // The destination is already usable. A cleanup failure must not report a failed migration.
    try {
        const resolved = fs.realpathSync(job);
        if (path.dirname(resolved) !== fs.realpathSync(parent) ||
            !path.basename(resolved).startsWith('.singroom-migration-') ||
            fs.lstatSync(job).isSymbolicLink())
            throw Error('作業フォルダを確認してください');
        fs.rmSync(resolved, { recursive: true, force: true });
    } catch {
        report.warnings.push('移行用の一時フォルダが残りました: ' + job);
    }
    write({ state: 'success', destination, report });
} catch (e) {
    write({ state: 'error', error: e.message, workFolder: job });
    process.exitCode = 1;
}
