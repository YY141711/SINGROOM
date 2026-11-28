// SPDX-License-Identifier: GPL-3.0-only
export function historyCounts(history) {
    const counts = {};
    for (const h of history || []) if (h.songId) counts[h.songId] = (counts[h.songId] || 0) + 1;
    return counts;
}
export function rankedSongs(db) {
    const counts = db.playCounts || historyCounts(db.history);
    return db.songs
        .map((song) => ({ song, count: Number(counts[song.id]) || 0 }))
        .filter((x) => x.count > 0)
        .sort((a, b) => b.count - a.count || a.song.title.localeCompare(b.song.title, 'ja'));
}
