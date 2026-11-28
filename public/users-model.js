// SPDX-License-Identifier: GPL-3.0-only
export const guest = () => ({ id: 'guest', name: 'ゲスト', icon: '', settings: {} });
export function normalizeUsers(users) {
    return [
        {
            ...guest(),
            ...(Array.isArray(users) ? users.find((u) => u.id === 'guest') : {}),
            id: 'guest',
            name: 'ゲスト',
        },
        ...(Array.isArray(users) ? users : []).filter((u) => u.id !== 'guest'),
    ];
}
export function userHistory(history, id) {
    return history.filter((h) => (h.userId || 'guest') === id);
}
export function userRange(history) {
    const ranges = history
        .flatMap((h) => (h.results || []).filter((r) => r.result?.valid).map((r) => r.result.range))
        .filter((r) => r?.length === 2 && r.every(Number.isFinite));
    return ranges.length
        ? [Math.min(...ranges.map((r) => r[0])), Math.max(...ranges.map((r) => r[1]))]
        : null;
}
export function recommendations(songs, history) {
    const byId = new Map(songs.map((s) => [s.id, s])),
        artists = new Map(),
        genres = new Map(),
        counts = new Map();
    for (const h of history) {
        const s = byId.get(h.songId);
        if (!s) continue;
        artists.set(s.artist, (artists.get(s.artist) || 0) + 1);
        genres.set(s.genre, (genres.get(s.genre) || 0) + 1);
        counts.set(s.id, (counts.get(s.id) || 0) + 1);
    }
    return songs
        .map((s) => ({
            song: s,
            weight:
                (artists.get(s.artist) || 0) * 3 +
                (genres.get(s.genre) || 0) -
                (counts.get(s.id) || 0) * 2,
        }))
        .sort((a, b) => b.weight - a.weight)
        .slice(0, 6)
        .map((x) => x.song);
}

export function toggleFavorite(library, userId, songId, enabled) {
    if (userId === 'guest') throw Error('ゲストはお気に入りを登録できません');
    const user = library.users.find((u) => u.id === userId);
    if (!user || !library.songs.some((s) => s.id === songId))
        throw Error('ユーザーまたは曲が見つかりません');
    const ids = new Set(user.favorites || []);
    if (enabled === true) ids.add(songId);
    else ids.delete(songId);
    user.favorites = [...ids];
}
