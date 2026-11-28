import { t as uiText } from './i18n.js';
// SPDX-License-Identifier: GPL-3.0-only
import { $, db, change, toast } from './shared.js';
import { allGenres, GENRES } from './catalog.js';
import { esc } from './model.js';
let deleting = '';
export function requestGenreDelete(name) {
    if (GENRES.includes(name)) return;
    deleting = name;
    $('genreDeleteText').textContent = '「' + deleting + uiText('genre-settings.4c9a33c595ff');
    $('genreDeleteDialog').showModal();
}
function render() {
    const genres = allGenres(db),
        pinned = db.settings.otherGenreLast !== false;
    $('genreManager').innerHTML = genres
        .map(
            (g, i) =>
                '<div class="genre-row"><span>' +
                esc(g) +
                '</span><button type="button" data-genre-up="' +
                esc(g) +
                '" ' +
                (i === 0 || (pinned && g === 'その他') ? 'disabled' : '') +
                ' aria-label="' +
                esc(g) +
                uiText('genre-settings.7bddfdfecd99') +
                esc(g) +
                '" ' +
                (i >= genres.length - 1 || (pinned && i >= genres.length - 2) ? 'disabled' : '') +
                ' aria-label="' +
                esc(g) +
                uiText('genre-settings.c3aa40addccd') +
                esc(g) +
                '" ' +
                (GENRES.includes(g) ? 'disabled' : '') +
                uiText('genre-settings.ea18203022d3'),
        )
        .join('');
}
$('genreManager').onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    try {
        if (b.dataset.genreDelete) {
            requestGenreDelete(b.dataset.genreDelete);
            return;
        } else {
            const name = b.dataset.genreUp || b.dataset.genreDown;
            if (!name) return;
            const order = allGenres(db),
                i = order.indexOf(name),
                j = i + (b.dataset.genreUp ? -1 : 1);
            if (i < 0 || j < 0 || j >= order.length) return;
            [order[i], order[j]] = [order[j], order[i]];
            await change('genreOrder', { order });
        }
        render();
    } catch (e) {
        toast(e.message);
    }
};
$('otherGenreLast').onchange = async () => {
    try {
        await change('settings', { settings: { otherGenreLast: $('otherGenreLast').checked } });
        render();
    } catch (e) {
        $('otherGenreLast').checked = db.settings.otherGenreLast !== false;
        toast(e.message);
    }
};
window.addEventListener('genresrefresh', render);
window.addEventListener('librarychange', render);

$('genreDeleteConfirm').onclick = async () => {
    if (!deleting) return;
    try {
        await change('deleteGenre', { name: deleting });
        $('genreDeleteDialog').close();
        render();
        toast(uiText('genre-settings.1e39b0573ec4'));
    } catch (e) {
        toast(e.message);
    }
};
$('genreDeleteDialog').addEventListener('close', () => {
    deleting = '';
});
