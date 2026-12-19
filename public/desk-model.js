// SPDX-License-Identifier: GPL-3.0-only
import { matches, normalize } from './model.js';
import { genreOf, parseTags, personMatches, people } from './catalog.js';
import { sortedSongs } from './room-model.js';
import { historyCounts } from './ranking-model.js';

// Ten character columns, two action columns, eleven gutters. A narrow screen
// uses one page at a time. Never sacrifice the last row to fit recommendations.
export function layout(width, height, native = false) {
    const minimum = 12 * 44 + 11 * 6;
    if (native || width < minimum || height < 6 * 44 + 5 * 6) return 'native';
    return width >= minimum + 24 + 270 ? 'split' : 'keys';
}

export function searchRows(db, { field, query, order, genre, tag }) {
    const songs = db.songs.filter(s => (!genre || genreOf(s) === genre) &&
        (!tag || parseTags(s.tags).includes(tag)));
    if (field === 'artist') return people(songs).filter(p => personMatches(p, query));
    const rows = songs.filter(s => matches(s, query, field));
    const sorted = sortedSongs(rows, order, db.songs);
    if (order === 'popular') {
        const counts = db.playCounts || historyCounts(db.history);
        sorted.sort((a,b) => (counts[b.id] || 0) - (counts[a.id] || 0));
    }
    return sorted;
}

export function recentSongs(db) {
    const byId = new Map(db.songs.map(s => [s.id, s]));
    const ids = new Set(db.history.map(h => h.songId));
    return [...ids].map(id => byId.get(id)).filter(Boolean);
}

// Highlight feasible following kana without disabling input. Voicing, alternate
// spelling and multi-word searches must still be possible.
export function nextLetters(rows, query, field) {
    const part = normalize(query.trim().split(/\s+/).pop());
    const letters = new Set();
    if (!part) return letters;
    for (const row of rows) {
        const names = field === 'artist' ? [row.name, row.reading] :
            [row.title, row.titleReading, ...(field === 'all' ? [row.artist, row.artistReading] : [])];
        for (const name of names) {
            const text = normalize(name);
            for (let i = text.indexOf(part); i >= 0; i = text.indexOf(part, i + 1)) {
                const after = text[i + part.length];
                if (after) letters.add(after.normalize('NFD')[0]);
            }
        }
    }
    return letters;
}
