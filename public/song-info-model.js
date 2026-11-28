// SPDX-License-Identifier: GPL-3.0-only
export function niconicoId(value) {
    try {
        const u = new URL(value),
            host = u.hostname.toLowerCase();
        if (
            !['www.nicovideo.jp', 'nicovideo.jp', 'nico.ms'].includes(host) ||
            u.username ||
            u.password ||
            !['http:', 'https:'].includes(u.protocol)
        )
            return null;
        const id = host === 'nico.ms' ? u.pathname.slice(1) : u.pathname.replace(/^\/watch\//, '');
        return /^(?:(?:sm|nm|so)\d+|\d{10})$/.test(id) ? id : null;
    } catch {
        return null;
    }
}
export function linkedSource(type, url) {
    const id = niconicoId(url);
    if (type === 'niconico') {
        if (!id) throw Error('有効なニコニコ動画URLを入力してください');
        return { type, videoId: id, url: 'https://www.nicovideo.jp/watch/' + id };
    }
    return null;
}
export function durationLabel(seconds) {
    return Number.isFinite(seconds) && seconds > 0
        ? Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
        : '長さ未取得';
}
export function versionsFor(song, songs) {
    return songs.filter(
        (s) =>
            s.id !== song.id &&
            (s.originalSongId === song.id ||
                (!s.originalSongId &&
                    s.originalSong?.title === song.title &&
                    s.originalSong?.artist === (song.artist || ''))),
    );
}
export function mixValue(kind, value) {
    const n = Number(value);
    if (!Number.isFinite(n)) throw Error('音量・テンポを確認してください');
    return Math.max(
        kind === 'tempo' ? 0.5 : 0,
        Math.min(kind === 'tempo' ? 1.5 : kind === 'echo' ? 0.5 : 1, n),
    );
}
export function dateLabel(date = new Date()) {
    return [
        String(date.getFullYear()).slice(-2),
        String(date.getMonth() + 1).padStart(2, '0'),
        String(date.getDate()).padStart(2, '0'),
    ].join('/');
}
