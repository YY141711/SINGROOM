// SPDX-License-Identifier: GPL-3.0-only
import { isDeepStrictEqual } from 'node:util';
import { renderStaticHtml } from './public/i18n-html.js';
import { normalizeWindowFont } from './public/window-font.js';
import { scoringPolicy } from './public/scoring-policy.js';
import { validLeakProfile } from './public/accompaniment-leak.js';
import { languages, localeFor } from './languages.mjs';
import { parseUstx } from './local-formats.mjs';
import { prepareUserData, readLibrary, writeLibrary } from './data-store.mjs';
import { validateLocalSong, localFile } from './local-content.mjs';
import { validateOkm, splitKaraoke, joinKaraoke } from './public/karaoke-data.js';
import { toggleFavorite } from './public/users-model.js';
import { systemRoute, systemBusy } from './system-service.mjs';
import { createAiScoringService } from './ai-scoring-service.mjs';
import { updateRoute, updateBusy, watchUpdateCompletion, startScheduledUpdateChecks } from './update-service.mjs';
import { cleanupTemporary } from './cache-service.mjs';
import { roomService, addresses, localRequest, currentRoomState } from './room-service.mjs';
import { allGenres, GENRES, rememberTags, parseTags } from './public/catalog.js';
import { historyCounts } from './public/ranking-model.js';
import { normalizeUsers } from './public/users-model.js';
import http from 'node:http';
import { assetRoute } from './assets.mjs';
import { alignmentRoute, alignmentBusy } from './alignment-service.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { reading, ruby, rubies } from './readings.mjs';
if (process.argv.includes('--local')) process.env.SINGROOM_LOCAL_ONLY = '1';
const localOnly = process.env.SINGROOM_LOCAL_ONLY === '1';
const root = path.dirname(fileURLToPath(import.meta.url)),
    userRoot = prepareUserData(root),
    db = process.env.SINGROOM_DATA_FILE || path.join(userRoot, 'data/library.json'),
    port = Number(process.env.SINGROOM_PORT) || 18765;
// Test/development servers must not remove a user's temporary files on exit.
if (process.env.SINGROOM_AUTO_EXIT === '1' || process.env.SINGROOM_DESKTOP_PID)
    process.on('exit', () => cleanupTemporary(userRoot));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(0));
const initial = {
    songs: [],
    settings: {
        firstRunPending: true,
        latency: 0,
        gate: 0.015,
        volume: 0.8,
        scoring: false,
        experimentalCenteredPitch: false,
        accompanimentLeakEnabled: false,
        playbackEnvironment: 'speakers',
        mic: '',
        layoutMode: 'dual',
        lyricFont: 'Yu Gothic',
        lyricColor: '#ff0000',
        lyricSize: 3.5,
        resultSeconds: 30,
    },
    history: [],
};
for (const name of [
    'data',
    'media',
    'standby-videos',
    ...[
        '抽象',
        'カートゥーン風',
        '恋愛風',
        '自然',
        'ライブ',
        '都市・夜景',
        '車・道路・車窓',
        '日常・生活',
        '青春・学校',
        '旅行・観光',
        'ノスタルジー',
        '季節',
        '花・植物',
        '水・水中',
        '宇宙・星空',
        '楽器・音楽小物',
        'ドラマ・人物',
    ].map((c) => 'backgrounds/' + c),
])
    fs.mkdirSync(path.join(userRoot, name), { recursive: true });
if (!fs.existsSync(db)) writeLibrary(db, initial);
{
    const lib = readLibrary(db);
    if (!lib.settings?.v26Migrated) {
        lib.users = normalizeUsers(lib.users);
        lib.settings = {
            ...lib.settings,
            resultSeconds: Math.max(30, Number(lib.settings?.resultSeconds) || 30),
            v26Migrated: true,
        };
        writeLibrary(db, lib);
    }
}
{
    const lib = readLibrary(db);
    if (!lib.settings?.localStorageMigrated) {
        lib.settings = { ...lib.settings, localStorageMigrated: true };
        writeLibrary(db, lib);
    }
}
const mime = {
    '.okm': 'application/json',
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.ogg': 'audio/ogg',
    '.m4a': 'audio/mp4',
    '.json': 'application/json',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
};
function send(res, status, obj) {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(obj));
}
{
    const lib = readLibrary(db);
    if (!lib.playCounts) {
        lib.playCounts = historyCounts(lib.history);
        writeLibrary(db, lib);
    }
}
const room = roomService(userRoot, port, { lan: !localOnly });
let lastHeartbeat = Date.now();
const appVersion = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
startScheduledUpdateChecks(root, appVersion);
const desktopPid = Number(process.env.SINGROOM_DESKTOP_PID);
if (Number.isSafeInteger(desktopPid) && desktopPid > 0) {
    setInterval(() => {
        try { process.kill(desktopPid, 0); }
        catch (error) { if (error.code === 'ESRCH') process.exit(0); }
    }, 500).unref();
}
if (process.env.SINGROOM_AUTO_EXIT === '1') {
    let lastTick = Date.now();
    setInterval(() => {
        const now = Date.now();
        if (now - lastTick > 30000) lastHeartbeat = now;
        lastTick = now;
        if (now - lastHeartbeat > 90000) process.exit(0);
    }, 10000).unref();
}
const aiScoringRoute = createAiScoringService({
    root,
    userRoot,
    dbFile: db,
    allowEarly: id => {
        const state = currentRoomState();
        return state?.phase === 'playing' && state.performanceId === id;
    },
    blocked: () => systemBusy() || alignmentBusy(),
});
const server = http.createServer(async (req, res) => {
    try {
        res.setHeader(
            'Content-Security-Policy',
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; worker-src 'self' blob:; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'self'",
        );
        res.setHeader('X-Content-Type-Options', 'nosniff');
        const u = new URL(req.url, 'http://localhost:' + port);
        const hosts = new Set([
            'localhost:' + port,
            '127.0.0.1:' + port,
            ...(localOnly ? [] : addresses().map((ip) => ip + ':' + port)),
        ]);
        if (!hosts.has(req.headers.host)) return send(res, 403, { error: 'Invalid host' });
        if (req.method !== 'GET' && req.headers.origin !== 'http://' + req.headers.host)
            return send(res, 403, { error: 'Invalid origin' });
        if (
            u.pathname !== '/api/pair' &&
            (u.pathname.startsWith('/api/') ||
                u.pathname.startsWith('/media/') ||
                u.pathname.startsWith('/backgrounds/') ||
                u.pathname.startsWith('/standby-videos/')) &&
            !room.authorize(req)
        )
            return send(res, 401, { error: '主画面のQRから接続してください' });
        if (u.pathname === '/api/heartbeat' && req.method === 'POST') {
            if (!localRequest(req)) return send(res, 403, { error: 'Local only' });
            lastHeartbeat = Date.now();
            return send(res, 200, { ok: true });
        }
        if (u.pathname === '/api/version' && req.method === 'GET')
            return send(res, 200, {
                version: appVersion,
                ...(localRequest(req) ? { processId: process.pid } : {}),
            });
        if (updateBusy() && req.method !== 'GET')
            return send(res, 409, {
                error: 'アップデートの処理中です。完了まで操作をお待ちください',
            });
        if (u.pathname === '/api/import/ustx' && req.method === 'POST') {
            let chunks = [],
                size = 0;
            for await (const chunk of req) {
                size += chunk.length;
                if (size > 8e6) throw Error('USTXは8MBまでです');
                chunks.push(chunk);
            }
            return send(res, 200, parseUstx(Buffer.concat(chunks).toString('utf8')));
        }
        if (await aiScoringRoute(req, res, u)) return;
        if (await updateRoute(req, res, u, { root, port, roomState: currentRoomState })) return;
        if (await systemRoute(req, res, u, root)) return;
        if (await room.route(req, res, u)) return;
        if (await assetRoute(req, res, u, userRoot)) return;
        if (u.pathname.startsWith('/api/krk/'))
            return send(res, 410, {
                error: 'KRKの取り込みは廃止しました。登録済みの曲はそのまま利用できます',
            });
        if (await alignmentRoute(req, res, u)) return;
        if (u.pathname === '/api/readings') {
            const title = u.searchParams.get('title') || '',
                artist = u.searchParams.get('artist') || '';
            if (title.length + artist.length > 2000) throw Error('文字数が多すぎます');
            return send(
                res,
                200,
                await (async () => {
                    const [t, a] = await rubies([title, artist]);
                    return {
                        titleReading: t.reading,
                        artistReading: a.reading,
                        readingAvailable: t.readingAvailable && a.readingAvailable,
                    };
                })(),
            );
        }
        if (u.pathname === '/api/standby-videos')
            return send(
                res,
                200,
                fs
                    .readdirSync(path.join(userRoot, 'standby-videos'))
                    .filter(
                        (name) =>
                            /\.(mp4|webm)$/i.test(name) &&
                            fs.statSync(path.join(userRoot, 'standby-videos', name)).isFile(),
                    )
                    .sort((a, b) => a.localeCompare(b, 'ja', { numeric: true }))
                    .map((name) => ({ name, url: '/standby-videos/' + encodeURIComponent(name) })),
            );
        if ((u.pathname === '/api/change' || u.pathname === '/api/ruby') && req.method === 'POST') {
            let chunks = [],
                size = 0;
            for await (const c of req) {
                size += c.length;
                if (size > 20e6) throw Error('データが大きすぎます');
                chunks.push(c);
            }
            const d = JSON.parse(Buffer.concat(chunks));
            if (u.pathname === '/api/ruby') {
                if (
                    !Array.isArray(d.texts) ||
                    d.texts.length > 1000 ||
                    d.texts.some((t) => typeof t !== 'string' || t.length > 5000)
                )
                    throw Error('歌詞が長すぎます');
                return send(res, 200, await rubies(d.texts));
            }
            const lib = readLibrary(db);
            lib.users = normalizeUsers(lib.users);
            if (!fs.existsSync(db + '.before-v2')) fs.copyFileSync(db, db + '.before-v2');
            if (d.action === 'song') {
                validateLocalSong(d.song, userRoot);
                if (!d.song?.id || !d.song.title) throw Error('曲情報が不足しています');
                if (d.song.originalSongId) {
                    const parent = lib.songs.find((s) => s.id === d.song.originalSongId);
                    if (
                        !parent ||
                        parent.id === d.song.id ||
                        parent.originalSongId ||
                        lib.songs.some((s) => s.originalSongId === d.song.id)
                    )
                        throw Error('原曲と別バージョンの組み合わせを確認してください');
                    d.song.originalSong = { title: parent.title, artist: parent.artist || '' };
                }
                if (
                    d.song.notesMemo !== undefined &&
                    (typeof d.song.notesMemo !== 'string' || d.song.notesMemo.length > 20000)
                )
                    throw Error('配布メモは20000文字以内で入力してください');
                if (
                    d.song.duration !== undefined &&
                    (!Number.isFinite(d.song.duration) ||
                        d.song.duration < 0 ||
                        d.song.duration > 86400)
                )
                    throw Error('曲の長さが不正です');
                const i = lib.songs.findIndex((s) => s.id === d.song.id);
                if (
                    i < 0 ||
                    JSON.stringify(parseTags(lib.songs[i].tags)) !==
                        JSON.stringify(parseTags(d.song.tags))
                )
                    lib.recentTags = rememberTags(lib.recentTags, d.song.tags);
                if (i < 0) lib.songs.push(d.song);
                else lib.songs[i] = d.song;
            } else if (d.action === 'duration') {
                const s = lib.songs.find((s) => s.id === d.id);
                if (!s || !Number.isFinite(d.duration) || d.duration <= 0 || d.duration > 86400)
                    throw Error('曲の長さが不正です');
                if (!s.durationManual && (!d.url || d.url === s.url)) s.duration = d.duration;
            } else if (d.action === 'versionLink') {
                const parent = lib.songs.find((s) => s.id === d.parentId),
                    child = lib.songs.find((s) => s.id === d.childId);
                if (
                    !parent ||
                    !child ||
                    parent === child ||
                    parent.originalSongId ||
                    lib.songs.some((s) => s.originalSongId === child.id)
                )
                    throw Error('原曲と別バージョンの組み合わせを確認してください');
                child.originalSongId = parent.id;
                child.originalSong = { title: parent.title, artist: parent.artist || '' };
                child.versionLabel = String(d.label || '別バージョン').slice(0, 100);
            } else if (d.action === 'deleteSong')
                lib.songs = lib.songs.filter((s) => s.id !== d.id);
            else if (d.action === 'settings') {
                if (
                    d.settings.accompanimentLeakEnabled !== undefined &&
                    typeof d.settings.accompanimentLeakEnabled !== 'boolean'
                )
                    throw Error('伴奏漏れ補正の設定を確認してください');
                if (
                    d.settings.playbackEnvironment !== undefined &&
                    !['speakers', 'headphones'].includes(d.settings.playbackEnvironment)
                )
                    throw Error('再生環境を確認してください');
                if (d.settings.accompanimentLeakProfiles !== undefined)
                    throw Error('伴奏漏れの測定結果を確認してください');
                if (
                    d.settings.experimentalCenteredPitch !== undefined &&
                    typeof d.settings.experimentalCenteredPitch !== 'boolean'
                )
                    throw Error('試験用の小声検出にはオンまたはオフを指定してください');
                if (d.settings.windowFont !== undefined) {
                    const family = normalizeWindowFont(d.settings.windowFont);
                    if (family === null) throw Error('ウィンドウ用フォントの名前を確認してください');
                    d.settings.windowFont = family;
                }
                if (d.settings.scoringPolicy !== undefined)
                    d.settings.scoringPolicy = scoringPolicy(d.settings.scoringPolicy);
                const check = (url) => {
                    if (url) localFile(userRoot, url, { background: true });
                };
                for (const key of ['standbyBgm', 'resultBgm'])
                    if (d.settings[key] !== undefined) check(d.settings[key]);
                for (const t of d.settings.standbyBgms || []) check(t.url);
                // No await between reading the library, checking the draft and committing it.
                if (d.expectedSettings && Object.keys(d.settings).some(key =>
                    !isDeepStrictEqual(lib.settings[key], d.expectedSettings[key]) &&
                    !isDeepStrictEqual(lib.settings[key], d.settings[key])
                )) {
                    return send(res, 409, { error: 'STUDIO_SETTINGS_CHANGED' });
                }
                if (d.settings.language !== undefined &&
                    d.settings.language !== (lib.settings.language || 'ja')) {
                    d.settings.windowFont = '';
                }
                lib.settings = { ...lib.settings, ...d.settings };
            } else if (d.action === 'leakProfile') {
                if (
                    !localRequest(req) ||
                    (d.profile !== null && !validLeakProfile(d.profile)) ||
                    (d.profile === null && (typeof d.key !== 'string' || d.key.length > 1600))
                )
                    throw Error('このPCで測った有効な測定結果が必要です');
                const key = d.profile?.key ?? d.key;
                lib.settings.accompanimentLeakProfiles = [
                    ...(d.profile ? [d.profile] : []),
                    ...(lib.settings.accompanimentLeakProfiles || []).filter((p) => p?.key !== key),
                ].slice(0, 12);
            } else if (d.action === 'history') {
                if (!d.entry?.songId || !d.entry.id) throw Error('履歴が不正です');
                if (!lib.history.some((h) => h.id === d.entry.id)) {
                    aiScoringRoute.attachCompleted(d.entry);
                    lib.history.unshift(d.entry);
                    lib.playCounts ||= historyCounts(lib.history.slice(1));
                    lib.playCounts[d.entry.songId] = (lib.playCounts[d.entry.songId] || 0) + 1;
                    lib.history = lib.history.slice(0, 5000);
                }
            } else if (d.action === 'favorite') toggleFavorite(lib, d.userId, d.songId, d.enabled);
            else if (d.action === 'user') {
                const u = d.user;
                if (!u?.id || typeof u.name !== 'string' || !u.name.trim() || u.name.length > 80)
                    throw Error('ユーザー名を入力してください');
                if (u.icon && !/^\/media\/[\w-]+\.(png|jpg|jpeg|webp)$/i.test(u.icon))
                    throw Error('アイコン画像が無効です');
                const profile = {
                    id: u.id,
                    name: u.id === 'guest' ? 'ゲスト' : u.name.trim(),
                    icon: u.icon || '',
                    settings: { guide: Boolean(u.settings?.guide) },
                };
                const i = lib.users.findIndex((x) => x.id === u.id);
                if (i < 0) lib.users.push(profile);
                else
                    lib.users[i] = {
                        ...lib.users[i],
                        ...profile,
                        settings: { ...lib.users[i].settings, ...profile.settings },
                        favorites: lib.users[i].favorites || [],
                    };
            } else if (d.action === 'deleteUser') {
                if (d.id === 'guest') throw Error('ゲストは削除できません');
                lib.users = lib.users.filter((u) => u.id !== d.id);
                lib.history = lib.history.map((h) =>
                    h.userId === d.id ? { ...h, userId: 'guest' } : h,
                );
            } else if (d.action === 'addGenre') {
                const name = String(d.name || '').trim();
                if (!name || name.length > 50) throw Error('ジャンル名は1〜50文字です');
                lib.genres = [...new Set([...(lib.genres || []), name])];
            } else if (d.action === 'deleteGenre') {
                if (GENRES.includes(d.name)) throw Error('標準ジャンルは削除できません');
                lib.genres = (lib.genres || []).filter((g) => g !== d.name);
                lib.genreOrder = (lib.genreOrder || []).filter((g) => g !== d.name);
                lib.songs = lib.songs.map((s) =>
                    s.genre === d.name ? { ...s, genre: 'その他' } : s,
                );
            } else if (d.action === 'genreOrder') {
                const known = allGenres(lib);
                if (
                    !Array.isArray(d.order) ||
                    d.order.length !== known.length ||
                    new Set(d.order).size !== known.length ||
                    d.order.some((g) => !known.includes(g))
                )
                    throw Error('ジャンルの並び順が不正です');
                lib.genreOrder = d.order;
            } else if (d.action === 'clearHistory')
                lib.history = d.userId
                    ? lib.history.filter((h) => (h.userId || 'guest') !== d.userId)
                    : [];
            else if (d.action === 'confirm') {
                const s = lib.songs.find((s) => s.id === d.id);
                if (s) s.confirmedIds = [...new Set([...(s.confirmedIds || []), d.videoId])];
            } else throw Error('未対応の操作です');
            writeLibrary(db, lib);
            return send(res, 200, lib);
        }
        if (u.pathname === '/api/library') {
            if (req.method === 'GET') {
                const lib = readLibrary(db);
                if (u.searchParams.get('fields') === 'settings')
                    return send(res, 200, { settings: lib.settings });
                lib.users = normalizeUsers(lib.users);
                return send(res, 200, lib);
            }
            if (req.method === 'PUT') {
                let chunks = [],
                    size = 0;
                for await (const c of req) {
                    size += c.length;
                    if (size > 20e6) throw Error('データが大きすぎます');
                    chunks.push(c);
                }
                const d = JSON.parse(Buffer.concat(chunks));
                if (!Array.isArray(d.songs) || !Array.isArray(d.history) || !d.settings)
                    throw Error('Invalid library');
                d.users = normalizeUsers(d.users);
                d.songs.forEach((s) => validateLocalSong(s, userRoot));
                writeLibrary(db, d);
                return send(res, 200, { ok: true });
            }
        }
        if (u.pathname === '/api/upload' && req.method === 'POST') {
            const ext = path.extname(u.searchParams.get('name') || '').toLowerCase();
            if (
                ![
                    '.mp4',
                    '.webm',
                    '.mp3',
                    '.wav',
                    '.ogg',
                    '.m4a',
                    '.mid',
                    '.midi',
                    '.ust',
                    '.ustx',
                    '.png',
                    '.jpg',
                    '.jpeg',
                    '.webp',
                ].includes(ext)
            )
                throw Error('対応する動画・音声を選んでください');
            const name = randomUUID() + ext,
                dest = path.join(userRoot, 'media', name),
                stream = fs.createWriteStream(dest);
            let size = 0;
            try {
                for await (const c of req) {
                    size += c.length;
                    if (
                        size >
                        (['.png', '.jpg', '.jpeg', '.webp'].includes(ext)
                            ? 8 * 1024 ** 2
                            : 2 * 1024 ** 3)
                    )
                        throw Error('上限は2GBです');
                    if (!stream.write(c)) await new Promise((r) => stream.once('drain', r));
                }
                await new Promise((r, j) => {
                    stream.on('error', j);
                    stream.end(r);
                });
            } catch (e) {
                stream.destroy();
                fs.rmSync(dest, { force: true });
                throw e;
            }
            return send(res, 200, { url: '/media/' + name });
        }
        if (u.pathname === '/api/backgrounds') {
            let list = [];
            for (const cat of fs.readdirSync(path.join(userRoot, 'backgrounds'))) {
                const p = path.join(userRoot, 'backgrounds', cat);
                if (fs.statSync(p).isDirectory())
                    for (const f of fs.readdirSync(p))
                        if (/\.(mp4|webm)$/i.test(f))
                            list.push({
                                category: cat,
                                name: f,
                                url:
                                    '/backgrounds/' +
                                    encodeURIComponent(cat) +
                                    '/' +
                                    encodeURIComponent(f),
                            });
            }
            return send(res, 200, list);
        }
        if (['/api/lyrics', '/api/provider', '/api/krk/export'].includes(u.pathname))
            return send(res, 410, {
                error: 'URLコンテンツ取得・旧共有形式の書き出しは廃止しました。ローカル素材とOKMを使用してください',
            });

        let rel = decodeURIComponent(u.pathname);
        if (rel === '/api/languages' && req.method === 'GET')
            return send(res, 200, { items: languages(root) });
        if (rel === '/') rel = '/index.html';
        if (rel === '/index.html' && u.searchParams.has('touch')) {
            const mode = u.searchParams.get('touch');
            const tool = u.searchParams.get('tool');
            if (mode === 'classic') {
                const query = new URLSearchParams({ touch: '1' });
                if (tool === 'add' || tool === 'edit') {
                    query.set('touch', 'editor');
                    query.set('tool', tool);
                } else if (tool === 'settings') {
                    query.set('touch', 'studio');
                } else if (['remote', 'history', 'users', 'scoring', 'song'].includes(tool)) {
                    query.set('view', tool);
                }
                if (u.searchParams.has('song')) query.set('song', u.searchParams.get('song'));
                res.writeHead(302, { Location: '/?' + query });
                return res.end();
            }
            if (mode !== 'studio' && mode !== 'editor') rel = '/desk.html';
        }
        const base =
            rel.startsWith('/media/') ||
            rel.startsWith('/backgrounds/') ||
            rel.startsWith('/standby-videos/')
                ? userRoot
                : path.join(root, 'public');
        const file = path.resolve(base, '.' + rel);
        if (!file.startsWith(base + path.sep)) return send(res, 403, { error: 'Forbidden' });
        if (!fs.existsSync(file) || !fs.statSync(file).isFile())
            return send(res, 404, { error: 'Not found' });
        if (!fs.realpathSync(file).startsWith(fs.realpathSync(base) + path.sep))
            return send(res, 403, { error: 'Forbidden' });
        if (rel === '/index.html' || rel === '/desk.html') {
            const locale = localeFor(root, readLibrary(db).settings?.language);
            const html = renderStaticHtml(
                fs.readFileSync(file, 'utf8'),
                locale.translate,
                locale.language,
            );
            res.writeHead(200, {
                'Content-Type': 'text/html; charset=utf-8',
                'Cache-Control': 'no-cache',
            });
            return res.end(html);
        }
        if (rel === '/locales/config.json') {
            const locale = localeFor(root, readLibrary(db).settings?.language);
            res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' });
            return res.end(JSON.stringify({ language: locale.language }));
        }
        const size = fs.statSync(file).size,
            headers = {
                'Content-Type': mime[path.extname(file)] || 'application/octet-stream',
                'Accept-Ranges': 'bytes',
            };
        const range = req.headers.range;
        if (range) {
            const m = /^bytes=(\d+)-(\d*)$/.exec(range);
            if (!m) {
                res.writeHead(416);
                return res.end();
            }
            const start = Number(m[1]),
                end = Math.min(m[2] ? Number(m[2]) : size - 1, size - 1);
            if (start > end) {
                res.writeHead(416, { 'Content-Range': `bytes */${size}` });
                return res.end();
            }
            res.writeHead(206, {
                ...headers,
                'Content-Length': end - start + 1,
                'Content-Range': `bytes ${start}-${end}/${size}`,
            });
            fs.createReadStream(file, { start, end }).pipe(res);
        } else {
            res.writeHead(200, { ...headers, 'Content-Length': size });
            fs.createReadStream(file).pipe(res);
        }
    } catch (e) {
        if (!res.headersSent && ['EPERM', 'EACCES', 'EBUSY', 'ENOSPC'].includes(e.code)) {
            console.error('SINGROOM storage', e.code);
            send(res, 503, { error: e.code === 'ENOSPC'
                ? '空き容量が不足しています。容量を確保して再試行してください。'
                : 'ファイルを使用中か、書き込めません。使用しているアプリや権限を確認して再試行してください。' });
        } else if (!res.headersSent) send(res, 400, { error: e.message });
        else res.end();
    }
});
server.listen(port, localOnly ? '127.0.0.1' : '0.0.0.0', () => {
    console.log(
        'SINGROOM → http://localhost:' +
            port +
            '\n終了は Ctrl+C。利用者データは本体と分離したUserDataに保存されます。',
    );
    if (process.platform === 'win32') {
        const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
        watchUpdateCompletion(root, version).catch(error =>
            console.warn('Update notification:', error.message),
        );
    }
});
