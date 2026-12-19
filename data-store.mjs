// SPDX-License-Identifier: GPL-3.0-only
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { splitKaraoke, joinKaraoke } from './public/karaoke-data.js';
// Portable data sits beside the program directory, outside the source checkout.
export const userRootFor = (root) =>
    path.resolve(
        process.env.SINGROOM_USER_DATA ||
            path.join(
                path.dirname(root),
                path.basename(root).toLowerCase() === 'app'
                    ? 'UserData'
                    : path.basename(root) + '-UserData',
            ),
    );
export function atomicJSON(file, value) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = file + '.' + randomUUID() + '.tmp';
    try {
        fs.writeFileSync(temp, JSON.stringify(value, null, 2), { flag: 'wx' });
        fs.renameSync(temp, file);
    } finally {
        fs.rmSync(temp, { force: true });
    }
}
function directory(file, id, revision) {
    if (!/^[\w-]{1,100}$/.test(id) || !/^[-\w]{1,100}$/.test(revision))
        throw Error('曲データの識別子が不正です');
    const parent = path.dirname(file),
        root = path.basename(parent) === 'data' ? path.dirname(parent) : parent,
        base = path.join(root, 'Songs', id, revision);
    for (let p = base; ; p = path.dirname(p)) {
        if (fs.existsSync(p) && fs.lstatSync(p).isSymbolicLink())
            throw Error('曲データにリンクは使用できません');
        if (p === root) break;
    }
    return base;
}
export function readLibrary(file) {
    const lib = JSON.parse(fs.readFileSync(file, 'utf8'));
    lib.songs = lib.songs.map((s) => {
        if (!s.localData) return s;
        const dir = directory(file, s.id, s.localData.revision);
        const read = (n) => JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8'));
        const media = read('media.local.json');
        delete media.format;
        delete media.version;
        return {
            ...s,
            ...media,
            ...joinKaraoke(read('lyrics.local'), read('karaoke.okm'), read('pitch.local')),
        };
    });
    return lib;
}
function canonical(value) {
    return Array.isArray(value)
        ? value.map(canonical)
        : value && typeof value === 'object'
          ? Object.fromEntries(
                Object.keys(value)
                    .sort()
                    .map((k) => [k, canonical(value[k])]),
            )
          : value;
}
export function writeLibrary(file, library) {
    if (fs.existsSync(file) && !fs.existsSync(file + '.before-gpl'))
        fs.copyFileSync(file, file + '.before-gpl');
    const saved = {
        ...library,
        songs: library.songs.map((song) => {
            const parts = splitKaraoke(song),
                revision = createHash('sha256')
                    .update(JSON.stringify(canonical(parts)))
                    .digest('hex'),
                dir = directory(file, song.id, revision);
            for (const [name, value] of [
                ['lyrics.local', parts.lyrics],
                ['pitch.local', parts.pitch],
                ['media.local.json', parts.media],
                ['karaoke.okm', parts.karaoke],
            ]) {
                const target = path.join(dir, name);
                const info = fs.lstatSync(target, { throwIfNoEntry: false });
                if (info && !info.isFile()) throw Error('曲データの保存先がファイルではありません');
                // The revision identifies immutable content. Fill missing parts before committing the index.
                if (!info) atomicJSON(target, value);
            }
            const metadata = { ...song, localData: { version: 1, revision } };
            for (const key of [
                'cues',
                'notes',
                'melodyOriginal',
                'pitchAnalysis',
                'lyricText',
                'type',
                'url',
                'visual',
                'analysisSource',
                'vocalAnalysisSource',
                'instrumentalSource',
                'guideVocal',
                'scoreSource',
                '_lyrics',
            ])
                delete metadata[key];
            return metadata;
        }),
    };
    atomicJSON(file, saved);
    return saved;
}
export function prepareUserData(root, { onProgress = () => {} } = {}) {
    const user = userRootFor(root);
    if (fs.existsSync(user) && fs.lstatSync(user).isSymbolicLink())
        throw Error('UserDataにリンクは使用できません');
    fs.mkdirSync(user, { recursive: true });
    const marker = path.join(user, 'migration.json');
    if (!fs.existsSync(marker)) {
        const legacy = fs.existsSync(path.join(root, 'UserData/data/library.json'))
            ? path.join(root, 'UserData')
            : root;
        for (const name of [
            'Songs',
            'media',
            'backgrounds',
            'standby-videos',
            'models',
            'cache',
            'data',
        ]) {
            const source = path.join(legacy, name),
                dest = path.join(user, name);
            if (process.env.SINGROOM_USER_DATA || !fs.existsSync(source)) continue;
            const base = fs.realpathSync(source);
            if (fs.lstatSync(source).isSymbolicLink())
                throw Error('旧データのルートにリンクがあります: ' + name);
            function copy(p, d) {
                // Chromium profiles can be locked while updating; originals remain in place.
                if (name === 'data' && p === path.join(source, 'browser-profile')) return;
                const stat = fs.lstatSync(p);
                let target = p;
                if (stat.isSymbolicLink()) {
                    target = fs.realpathSync(p);
                    if (
                        !['models', 'cache'].includes(name) ||
                        !target.startsWith(base + path.sep) ||
                        !fs.statSync(target).isFile()
                    )
                        throw Error(
                            '旧データにフォルダ外または未対応のリンクがあります: ' +
                                path.relative(source, p),
                        );
                }
                if (fs.existsSync(d) && fs.lstatSync(d).isSymbolicLink())
                    throw Error('移行先にリンクがあります');
                if (stat.isDirectory()) {
                    if (fs.existsSync(d) && !fs.statSync(d).isDirectory())
                        throw Error('移行先がフォルダではありません');
                    fs.mkdirSync(d, { recursive: true });
                    for (const entry of fs.readdirSync(p))
                        copy(path.join(p, entry), path.join(d, entry));
                } else {
                    if (fs.existsSync(d)) return;
                    const temp = d + '.migration-' + randomUUID();
                    try {
                        fs.copyFileSync(target, temp, fs.constants.COPYFILE_EXCL);
                        fs.renameSync(temp, d);
                    } finally {
                        fs.rmSync(temp, { force: true });
                    }
                }
            }
            onProgress({ directory: name });
            copy(source, dest);
        }
        atomicJSON(marker, {
            version: 2,
            created: new Date().toISOString(),
            originalsPreserved: true,
        });
    }
    for (const name of [
        'data',
        'media',
        'backgrounds',
        'standby-videos',
        'models',
        'cache',
        'Songs',
    ])
        fs.mkdirSync(path.join(user, name), { recursive: true });
    return user;
}
