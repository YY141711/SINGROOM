import { t as uiText } from './i18n.js';
// SPDX-License-Identifier: GPL-3.0-only
import { $, db } from './shared.js';
import { people, personMatches } from './catalog.js';
const pickers = [];
for (const [role, title] of [
    ['artist', uiText('people-pickers.a804ca0c7be0')],
    ['lyricist', uiText('people-pickers.c9dcb447cac5')],
    ['composer', uiText('people-pickers.d4538415e123')],
]) {
    const field = document.querySelector('#songForm [name="' + role + '"]');
    const wrapper = document.createElement('div'),
        search = document.createElement('input'),
        select = document.createElement('select');
    search.type = 'search';
    search.placeholder =
        uiText('people-pickers.bfecfeca575e') + title + uiText('people-pickers.316c4ce52570');
    search.setAttribute('aria-label', title + uiText('people-pickers.b2062093ac89'));
    select.setAttribute(
        'aria-label',
        uiText('people-pickers.bfecfeca575e') + title + uiText('people-pickers.814c9a330e5e'),
    );
    wrapper.append(search, select);
    field.after(wrapper);
    const render = () => {
        const candidates = people(db.songs, role).filter((p) => personMatches(p, search.value));
        select.replaceChildren(
            new Option(
                candidates.length
                    ? uiText('people-pickers.edd301d21377')
                    : uiText('people-pickers.621d99d368ed'),
                '',
            ),
        );
        for (const p of candidates)
            select.add(
                new Option(p.name + '（' + p.count + uiText('people-pickers.36aafb17dd30'), p.key),
            );
        select.disabled = !candidates.length;
    };
    search.addEventListener('input', render);
    select.addEventListener('change', () => {
        const p = people(db.songs, role).find((p) => p.key === select.value);
        if (!p) return;
        field.value = p.name;
        if (role === 'artist')
            document.querySelector('#songForm [name="artistReading"]').value = p.reading;
        field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    pickers.push({ search, render });
    render();
}
new MutationObserver(() => {
    if ($('addDialog').open)
        for (const p of pickers) {
            p.search.value = '';
            p.render();
        }
}).observe($('addDialog'), { attributes: true, attributeFilter: ['open'] });
window.addEventListener('librarychange', () => pickers.forEach((p) => p.render()));
