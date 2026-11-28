// SPDX-License-Identifier: GPL-3.0-only
export function randomRecommendations(songs, count = 4, rng = Math.random) {
    const unique = [...new Map(songs.map((s) => [s.id, s])).values()];
    for (let i = unique.length - 1; i > 0; i--) {
        const j = Math.min(i, Math.floor(rng() * (i + 1)));
        [unique[i], unique[j]] = [unique[j], unique[i]];
    }
    return unique.slice(0, Math.max(0, count));
}
export function isUnsearched(query, genre, tag, artist) {
    return !String(query || '').trim() && !genre && !tag && !artist;
}
