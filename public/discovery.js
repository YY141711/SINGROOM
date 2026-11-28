import { t as uiText } from './i18n.js';
// SPDX-License-Identifier: GPL-3.0-only
import { $, db } from './shared.js';
import { esc } from './model.js';
import { allGenres, genreOf } from './catalog.js';
import { rankedSongs } from './ranking-model.js';
export function setupDiscovery(openSong, setView) {
    let category = '';
    function render() {
        const ranking = $('discoveryPage').dataset.kind === 'ranking';
        $('rankingExplanation').hidden = !ranking;
        $('discoveryItems').classList.toggle('genre-grid', !ranking && !category);
        if (!ranking && !category) {
            $('discoveryHeading').textContent = uiText('discovery.19dc0a9cf176');
            $('discoveryItems').innerHTML = allGenres(db)
                .map(
                    (g) =>
                        '<button class="genre-choice" data-discover-genre="' +
                        esc(g) +
                        '"><strong>' +
                        esc(g) +
                        '</strong><small>' +
                        db.songs.filter((s) => genreOf(s) === g).length +
                        uiText('discovery.fe58dd3e2a90'),
                )
                .join('');
            return;
        }
        $('discoveryHeading').textContent = ranking ? uiText('discovery.e7b81a331c2e') : category;
        const items = ranking
            ? rankedSongs(db)
            : db.songs.filter((s) => genreOf(s) === category).map((song) => ({ song }));
        $('discoveryItems').innerHTML =
            (!ranking ? uiText('discovery.17b0ab1ba7d4') : '') +
            items
                .map(
                    ({ song, count }, i) =>
                        '<button class="song song-card" data-discover-song="' +
                        esc(song.id) +
                        '"><span class="badge">' +
                        (count === undefined
                            ? esc(genreOf(song))
                            : i +
                              1 +
                              uiText('discovery.7adb0b802896') +
                              count +
                              uiText('discovery.6da3e5c03ac7')) +
                        '</span><b>' +
                        esc(song.title) +
                        '</b><small>' +
                        esc(song.artist || '') +
                        '</small><span>›</span></button>',
                )
                .join('') +
            (items.length ? '' : uiText('discovery.273d1ed18355'));
    }
    document.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.discovery) {
            category = '';
            $('discoveryPage').dataset.kind = b.dataset.discovery;
            render();
            setView('discovery');
        }
        if (b.dataset.discoverGenre) {
            category = b.dataset.discoverGenre;
            render();
        }
        if (b.dataset.discoverSong) openSong(b.dataset.discoverSong, 'discovery');
    });
    for (const event of ['librarychange', 'viewchange'])
        window.addEventListener(event, () => {
            if (!$('discoveryPage').hidden) render();
        });
}
