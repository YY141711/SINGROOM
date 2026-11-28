// SPDX-License-Identifier: GPL-3.0-only
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import yauzl from 'yauzl';

export const USER_DIRS = [
    'UserData',
    'data',
    'media',
    'backgrounds',
    'standby-videos',
    'models',
    'cache',
];
const MAX_FILES = 300000,
    MAX_EXPANDED = 128 * 1024 ** 3;
const reserved = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
const table = Array.from({ length: 256 }, (_, n) => {
    for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n >>> 0;
});
export function safeRelative(value) {
    if (
        typeof value !== 'string' ||
        !value ||
        value.includes('\\') ||
        value.startsWith('/') ||
        value.length > 1000
    )
        throw Error('ZIPのファイル名が不正です');
    const parts = value.replace(/\/$/, '').split('/');
    if (
        parts.some(
            (p) =>
                !p ||
                p === '.' ||
                p === '..' ||
                /[\x00-\x1f<>:"|?*]/.test(p) ||
                /[. ]$/.test(p) ||
                reserved.test(p),
        )
    )
        throw Error('ZIPに安全でないファイル名があります');
    return parts.join('/');
}
export function safeTarget(base, relative) {
    const rel = safeRelative(relative),
        root = path.resolve(base),
        dest = path.resolve(root, ...rel.split('/'));
    if (!dest.startsWith(root + path.sep)) throw Error('保存先の外を変更できません');
    for (let p = dest; ; p = path.dirname(p)) {
        if (fs.existsSync(p) && fs.lstatSync(p).isSymbolicLink())
            throw Error('リンク・ジャンクションを含む場所には書き込めません');
        if (p === root) break;
    }
    return dest;
}
export async function hashFile(file) {
    const h = createHash('sha256');
    for await (const b of fs.createReadStream(file)) h.update(b);
    return h.digest('hex');
}
export async function extractZip(
    file,
    stage,
    { onProgress = () => {}, maxBytes = MAX_EXPANDED } = {},
) {
    if (fs.existsSync(stage)) throw Error('展開先は新しいフォルダにしてください');
    fs.mkdirSync(stage, { recursive: true });
    const zip = await new Promise((resolve, reject) =>
        yauzl.open(
            file,
            { lazyEntries: true, validateEntrySizes: true, strictFileNames: true },
            (e, z) => (e ? reject(e) : resolve(z)),
        ),
    );
    let expanded = 0,
        count = 0;
    const names = new Set();
    try {
        await new Promise((resolve, reject) => {
            zip.on('error', reject);
            zip.on('end', resolve);
            zip.on('entry', (entry) => {
                (async () => {
                    const rel = safeRelative(entry.fileName),
                        key = rel.toLowerCase(),
                        mode = entry.externalFileAttributes >>> 16;
                    if (++count > MAX_FILES || (expanded += entry.uncompressedSize) > maxBytes)
                        throw Error('ZIPの展開サイズまたはファイル数が上限を超えています');
                    if (names.has(key)) throw Error('ZIPに重複するファイル名があります');
                    names.add(key);
                    if ((mode & 0xf000) === 0xa000 || entry.generalPurposeBitFlag & 1)
                        throw Error('リンクまたは暗号化されたZIPは使用できません');
                    const dest = safeTarget(stage, rel);
                    if (entry.fileName.endsWith('/')) fs.mkdirSync(dest, { recursive: true });
                    else {
                        fs.mkdirSync(path.dirname(dest), { recursive: true });
                        const stream = await new Promise((r, j) =>
                            zip.openReadStream(entry, (e, s) => (e ? j(e) : r(s))),
                        );
                        let size = 0,
                            crc = 0xffffffff;
                        const check = new Transform({
                            transform(chunk, _, cb) {
                                size += chunk.length;
                                for (const b of chunk) crc = table[(crc ^ b) & 255] ^ (crc >>> 8);
                                cb(
                                    size > entry.uncompressedSize
                                        ? Error('ZIPのサイズが一致しません')
                                        : null,
                                    chunk,
                                );
                            },
                        });
                        await pipeline(stream, check, fs.createWriteStream(dest, { flags: 'wx' }));
                        if (
                            size !== entry.uncompressedSize ||
                            (crc ^ 0xffffffff) >>> 0 !== entry.crc32
                        )
                            throw Error('ZIPが破損しています');
                    }
                    if (count % 100 === 0) onProgress({ files: count, bytes: expanded });
                    zip.readEntry();
                })().catch(reject);
            });
            zip.readEntry();
        });
    } finally {
        zip.close();
    }
    return { files: count, bytes: expanded };
}
function findFile(base, name, depth = 0) {
    if (depth > 3) return [];
    const found = [];
    for (const e of fs.readdirSync(base, { withFileTypes: true })) {
        if (e.isFile() && e.name === name) found.push(path.join(base, e.name));
        else if (
            e.isDirectory() &&
            !['node_modules', 'runtime', 'cache', 'models', 'media'].includes(e.name)
        )
            found.push(...findFile(path.join(base, e.name), name, depth + 1));
    }
    return found;
}
export function versionNumber(value) {
    if (!/^\d+\.\d+\.\d+$/.test(value || '')) throw Error('バージョンが不正です');
    return value.split('.').map(Number);
}
export function newerVersion(next, current) {
    const a = versionNumber(next),
        b = versionNumber(current);
    for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
    return false;
}
export function codePath(rel) {
    safeRelative(rel);
    if (['start.cmd', 'README.md'].includes(rel)) return true;
    if (!rel.startsWith('app/')) return false;
    const p = rel.slice(4),
        parts = p.split('/');
    if (USER_DIRS.includes(parts[0])) return false;
    if (parts[0] === 'runtime') return ['runtime/node.exe', 'runtime/LICENSE.txt'].includes(p);
    if (parts.length > 1)
        return (
            ['public', 'node_modules', 'alignment', 'scripts', '.github'].includes(parts[0]) &&
            !parts.includes('__pycache__')
        );
    return (
        (['LICENSE', 'NOTICE', 'COPYING', '.gitignore'].includes(p) ||
            /\.(mjs|json|md|cmd|ps1|vbs)$/i.test(p)) &&
        p !== 'release.json'
    );
}
export async function inspectRelease(stage) {
    const candidates = findFile(stage, 'release.json').filter(
        (p) => path.basename(path.dirname(p)) === 'app',
    );
    if (candidates.length !== 1) throw Error('新形式のSINGROOM配布ZIPを指定してください');
    const file = candidates[0],
        base = path.dirname(path.dirname(file)),
        m = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (
        m.format !== 'SINGROOM-RELEASE' ||
        m.schema !== 1 ||
        !Array.isArray(m.files) ||
        !m.files.length ||
        m.files.length > MAX_FILES
    )
        throw Error('配布ZIPの情報が不正です');
    versionNumber(m.version);
    const seen = new Set();
    for (const item of m.files) {
        if (
            !codePath(item.path) ||
            seen.has(item.path.toLowerCase()) ||
            !Number.isSafeInteger(item.size) ||
            item.size < 0 ||
            !/^[a-f0-9]{64}$/.test(item.sha256)
        )
            throw Error('配布ファイル一覧が不正です');
        seen.add(item.path.toLowerCase());
        const p = safeTarget(base, item.path);
        if (
            !fs.existsSync(p) ||
            !fs.statSync(p).isFile() ||
            fs.statSync(p).size !== item.size ||
            (await hashFile(p)) !== item.sha256
        )
            throw Error('配布ZIPの内容が一致しません: ' + item.path);
    }
    for (const p of [
        'start.cmd',
        'README.md',
        'app/server.mjs',
        'app/launch.vbs',
        'app/runtime/node.exe',
        'app/package.json',
        'app/public/index.html',
        'app/update-worker.mjs',
    ])
        if (!seen.has(p.toLowerCase())) throw Error('必須ファイルが不足しています: ' + p);
    function checkListed(dir) {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const p = path.join(dir, entry.name);
            if (entry.isDirectory()) checkListed(p);
            else {
                const rel = path.relative(base, p).split(path.sep).join('/');
                if (p !== file && !seen.has(rel.toLowerCase()))
                    throw Error('配布一覧にないファイルがあります: ' + rel);
            }
        }
    }
    checkListed(base);
    if (
        JSON.parse(fs.readFileSync(path.join(base, 'app/package.json'), 'utf8')).version !==
        m.version
    )
        throw Error('バージョン情報が一致しません');
    return { base, manifest: m, manifestFile: file };
}
export async function installRelease(release, destination) {
    if (fs.existsSync(destination))
        throw Error('出力先が既に存在します。別の名前を指定してください');
    fs.mkdirSync(destination, { recursive: true });
    for (const item of release.manifest.files) {
        const dest = safeTarget(destination, item.path);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(safeTarget(release.base, item.path), dest);
    }
    fs.copyFileSync(release.manifestFile, path.join(destination, 'app/release.json'));
    for (const name of USER_DIRS)
        fs.mkdirSync(path.join(destination, 'app', name), { recursive: true });
}
// All originals are backed up before the first replacement. User directories never enter this journal.
export async function applyRelease(release, install, backup, { beforeCopy = () => {} } = {}) {
    const entries = [...release.manifest.files, { path: 'app/release.json' }];
    const oldManifest = path.join(install, 'app/release.json');
    if (fs.existsSync(oldManifest)) {
        const old = JSON.parse(fs.readFileSync(oldManifest, 'utf8'));
        for (const item of old.files || [])
            if (codePath(item.path) && !entries.some((e) => e.path === item.path))
                entries.push({ path: item.path, remove: true });
    }
    const originals = [];
    if (fs.existsSync(backup)) throw Error('バックアップ先が既に存在します');
    fs.mkdirSync(backup, { recursive: true });
    for (const item of entries) {
        const dest = safeTarget(install, item.path);
        if (fs.existsSync(dest) && !fs.statSync(dest).isFile())
            throw Error('更新先がファイルではありません');
        const exists = fs.existsSync(dest);
        originals.push({ path: item.path, exists });
        if (exists) {
            const saved = safeTarget(backup, item.path);
            fs.mkdirSync(path.dirname(saved), { recursive: true });
            fs.copyFileSync(dest, saved);
        }
    }
    fs.writeFileSync(path.join(backup, 'journal.json'), JSON.stringify(originals, null, 2));
    try {
        for (const item of entries) {
            beforeCopy(item);
            const dest = safeTarget(install, item.path);
            if (item.remove) {
                if (fs.existsSync(dest)) fs.unlinkSync(dest);
                continue;
            }
            const source =
                item.path === 'app/release.json'
                    ? release.manifestFile
                    : safeTarget(release.base, item.path);
            fs.mkdirSync(path.dirname(dest), { recursive: true });
            fs.copyFileSync(source, dest);
        }
    } catch (error) {
        restoreRelease(install, backup);
        throw error;
    }
    return { version: release.manifest.version, backup };
}
export function restoreRelease(install, backup) {
    const journal = JSON.parse(fs.readFileSync(path.join(backup, 'journal.json'), 'utf8'));
    for (const item of journal) {
        if (item.path !== 'app/release.json' && !codePath(item.path))
            throw Error('復元情報が不正です');
        const dest = safeTarget(install, item.path);
        if (item.exists) {
            fs.mkdirSync(path.dirname(dest), { recursive: true });
            fs.copyFileSync(safeTarget(backup, item.path), dest);
        } else if (fs.existsSync(dest)) fs.unlinkSync(dest);
    }
}
export async function migrateLegacy(
    legacyStage,
    release,
    destination,
    { onProgress = () => {} } = {},
) {
    const candidates = findFile(legacyStage, 'library.json').filter(
        (p) => path.basename(path.dirname(p)) === 'data',
    );
    if (candidates.length !== 1)
        throw Error(
            '旧SINGROOMフォルダをZIP化したファイルを指定してください（data/library.jsonが必要です）',
        );
    const dbFile = candidates[0],
        oldRoot = path.dirname(path.dirname(dbFile)),
        db = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
    if (
        !Array.isArray(db.songs) ||
        !Array.isArray(db.history) ||
        !db.settings ||
        typeof db.settings !== 'object'
    )
        throw Error('旧ライブラリーの形式が不正です');
    await installRelease(release, destination);
    let copied = 0;
    async function copyTree(src, rel) {
        const st = fs.lstatSync(src);
        if (st.isSymbolicLink()) throw Error('移行元にリンクがあります');
        const dest = safeTarget(destination, 'app/' + rel);
        if (st.isDirectory()) {
            fs.mkdirSync(dest, { recursive: true });
            for (const n of fs.readdirSync(src)) await copyTree(path.join(src, n), rel + '/' + n);
        } else {
            fs.mkdirSync(path.dirname(dest), { recursive: true });
            fs.copyFileSync(src, dest);
            if (++copied % 100 === 0) onProgress({ files: copied });
        }
    }
    for (const name of USER_DIRS)
        if (fs.existsSync(path.join(oldRoot, name))) await copyTree(path.join(oldRoot, name), name);
    const runtime = path.join(oldRoot, 'runtime');
    if (fs.existsSync(runtime))
        for (const name of fs.readdirSync(runtime))
            if (!['node.exe', 'license.txt', 'setup.lock'].includes(name.toLowerCase()))
                await copyTree(path.join(runtime, name), 'runtime/' + name);
    // Keep local URLs and unknown library fields byte-for-byte; new server owns existing compatible defaults.
    const report = {
        version: release.manifest.version,
        songs: db.songs.length,
        users: db.users?.length || 1,
        history: db.history.length,
        copiedFiles: copied,
        originalUntouched: true,
        warnings: [
            '移行元フォルダ外のファイルは含まれません。外部ファイルを参照する曲は移行後に確認してください。',
            '元のZIPは残してください。旧ブラウザープロファイルは同時に起動しないでください。',
        ],
    };
    fs.writeFileSync(
        path.join(destination, 'app/data/migration-report.json'),
        JSON.stringify(report, null, 2),
    );
    return report;
}
