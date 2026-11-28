// SPDX-License-Identifier: GPL-3.0-only
import fs from 'node:fs';
import path from 'node:path';
const definitions = {
    temporary: { label: '一時作業・転送ファイル', names: ['jobs', 'tmp', 'krk'] },
    analysis: {
        label: '音声取得・解析結果',
        pattern: /^(?:[\w-]{11}|local-[a-f0-9]{24}|niconico-(?:(?:sm|nm|so)\d+|\d{10}))$/,
    },
    downloads: { label: '導入ファイルのダウンロード', names: ['pip', 'setup', 'yt-dlp'] },
};
// Never traverse links/junctions. Both lexical and resolved paths must remain in cache.
function cacheBase(root) {
    const base = path.resolve(root, 'cache');
    if (!fs.existsSync(base)) return null;
    const st = fs.lstatSync(base);
    if (!st.isDirectory() || st.isSymbolicLink() || fs.realpathSync(base) !== base)
        throw Error('キャッシュの参照先を確認してください');
    return base;
}
function safeTree(file, base) {
    const st = fs.lstatSync(file);
    if (st.isSymbolicLink()) throw Error('リンクを含むキャッシュは削除できません');
    const resolved = fs.realpathSync(file);
    if (!resolved.startsWith(base + path.sep)) throw Error('キャッシュ外の参照を削除できません');
    let bytes = st.isFile() ? st.size : 0,
        files = st.isFile() ? 1 : 0;
    if (st.isDirectory())
        for (const name of fs.readdirSync(file)) {
            const v = safeTree(path.join(file, name), base);
            bytes += v.bytes;
            files += v.files;
        }
    return { bytes, files };
}
function targets(root, kind) {
    if (!Object.hasOwn(definitions, kind)) throw Error('削除対象を確認してください');
    const d = definitions[kind],
        base = cacheBase(root);
    if (!base) return [];
    return fs
        .readdirSync(base)
        .filter(
            (n) =>
                d.names?.includes(n) ||
                (d.pattern?.test(n) &&
                    !Object.values(definitions).some((v) => v.names?.includes(n))),
        )
        .map((n) => path.join(base, n));
}
export function cacheSummary(root) {
    return Object.entries(definitions).map(([kind, d]) => {
        let bytes = 0,
            files = 0,
            warning = '';
        for (const file of targets(root, kind))
            try {
                const v = safeTree(file, cacheBase(root));
                bytes += v.bytes;
                files += v.files;
            } catch (e) {
                warning = e.message;
            }
        return { kind, label: d.label, bytes, files, warning };
    });
}
export function clearCache(root, kind) {
    const base = cacheBase(root),
        files = targets(root, kind);
    for (const file of files) safeTree(file, base);
    for (const file of files) fs.rmSync(file, { recursive: true, force: true });
    return { ok: true };
}
export function cacheProcessBusy(root) {
    const markers = [path.join(root, 'runtime/setup.lock')],
        jobs = path.join(root, 'cache/jobs');
    try {
        if (fs.existsSync(jobs) && !fs.lstatSync(jobs).isSymbolicLink())
            for (const name of fs.readdirSync(jobs))
                markers.push(path.join(jobs, name, 'process.json'));
    } catch {
        return true;
    }
    for (const file of markers)
        if (fs.existsSync(file)) {
            try {
                const { pid } = JSON.parse(fs.readFileSync(file));
                if (!Number.isInteger(pid) || pid <= 0) return true;
                process.kill(pid, 0);
                return true;
            } catch (e) {
                if (e.code !== 'ESRCH') return true;
            }
        }
    return false;
}
export function cleanupTemporary(root) {
    try {
        if (!cacheProcessBusy(root)) clearCache(root, 'temporary');
    } catch (e) {
        console.error('Temporary cache retained:', e.message);
    }
}
