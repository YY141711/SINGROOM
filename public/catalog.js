// SPDX-License-Identifier: GPL-3.0-only
import { normalize } from './model.js';
export const GENRES = [
    'J-POP',
    '演歌',
    'アニメ',
    'ボーカロイド',
    'K-POP',
    'ロック',
    '洋楽',
    '童謡',
    '合唱',
    'その他',
];
export function genreOf(song) {
    return String(song.genre || '').trim() || 'その他';
}
export function allGenres(db) {
    const items = [...new Set([...GENRES, ...(db.genres || []), ...db.songs.map(genreOf)])],
        order = db.genreOrder || [];
    items.sort((a, b) => {
        const x = order.indexOf(a),
            y = order.indexOf(b);
        return (x < 0 ? 999 : x) - (y < 0 ? 999 : y);
    });
    return db.settings?.otherGenreLast === false
        ? items
        : [...items.filter((g) => g !== 'その他'), 'その他'];
}
export function personKey(name) {
    return String(name || '')
        .normalize('NFKC')
        .trim()
        .replace(/\s+/g, ' ')
        .toLowerCase();
}
export function parseTags(value) {
    const raw = Array.isArray(value) ? value : String(value || '').split(/[,，、\n]/);
    const seen = new Set();
    return raw
        .map((t) => String(t).normalize('NFKC').trim().replace(/^#+/, ''))
        .filter((t) => {
            const key = personKey(t);
            if (!key || seen.has(key)) return false;
            seen.add(key);
            return true;
        });
}
export function catalogMatches(song, genre = '', tag = '') {
    return (
        (!genre || genreOf(song) === genre) &&
        (!tag || parseTags(song.tags).some((t) => personKey(t) === personKey(tag)))
    );
}
export function knownTags(songs) {
    const tags = new Map();
    for (const song of songs)
        for (const tag of parseTags(song.tags)) {
            const key = personKey(tag),
                item = tags.get(key) || { name: tag, count: 0 };
            item.count++;
            tags.set(key, item);
        }
    return [...tags.values()].sort((a, b) => a.name.localeCompare(b.name, 'ja'));
}
export function recentTags(db) {
    const known = new Map(knownTags(db.songs).map((t) => [personKey(t.name), t.name]));
    const ordered = parseTags([
        ...(db.recentTags || []),
        ...db.songs
            .slice()
            .sort((a, b) =>
                String(b.updatedAt || b.createdAt || '').localeCompare(
                    String(a.updatedAt || a.createdAt || ''),
                ),
            )
            .flatMap((s) => parseTags(s.tags)),
    ]);
    return ordered.filter((t) => known.has(personKey(t))).map((t) => known.get(personKey(t)));
}
export function tagChoices(db, query = '', limit = 10) {
    const q = personKey(query);
    return (
        q
            ? knownTags(db.songs)
                  .map((t) => t.name)
                  .filter((t) => personKey(t).includes(q))
            : recentTags(db)
    ).slice(0, limit);
}
export function rememberTags(previous, tags) {
    return parseTags([...parseTags(tags), ...parseTags(previous)]).slice(0, 100);
}
export function people(songs, role = 'artist') {
    const fields = role === 'artist' ? ['artist'] : ['lyricist', 'composer'],
        map = new Map();
    for (const song of songs) {
        const perSong = new Set();
        for (const field of fields) {
            const name = String(song[field] || '').trim(),
                key = personKey(name);
            if (!key || perSong.has(key)) continue;
            perSong.add(key);
            const item = map.get(key) || { key, name, reading: '', count: 0 };
            item.count++;
            if (role === 'artist' && !item.reading && song.artistReading)
                item.reading = song.artistReading;
            map.set(key, item);
        }
    }
    return [...map.values()].sort((a, b) =>
        (a.reading || a.name).localeCompare(b.reading || b.name, 'ja'),
    );
}
export function personMatches(person, q) {
    const hay = normalize(person.name + ' ' + person.reading);
    return String(q)
        .trim()
        .split(/\s+/)
        .every((word) => hay.includes(normalize(word)));
}
export function songsForArtist(songs, key) {
    return songs.filter((s) => personKey(s.artist) === key);
}
