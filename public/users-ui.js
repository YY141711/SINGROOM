import { t as uiText } from './i18n.js';
// SPDX-License-Identifier: GPL-3.0-only
import { $, db, api, change, toast } from './shared.js';
import { esc } from './model.js';
import { userHistory, userRange, recommendations } from './users-model.js';
import { noteName } from './engine.js';
import { confirmMenu } from './menu-ui.js';
let editing = 'guest',
    showView;
export const currentUser = () => 'guest';
export const userName = (id) =>
    db.users?.find((u) => u.id === id)?.name || uiText('users-ui.f5b3d17bf2bb');
export function userOptions(selected = 'guest') {
    return (db.users || [])
        .map(
            (u) =>
                '<option value="' +
                esc(u.id) +
                '" ' +
                (selected === u.id ? 'selected' : '') +
                '>' +
                esc(u.name) +
                '</option>',
        )
        .join('');
}
function cards(attribute, selected) {
    return (db.users || [])
        .map(
            (u) =>
                '<button type="button" class="user-card" ' +
                attribute +
                '="' +
                esc(u.id) +
                '" ' +
                (selected !== undefined ? 'aria-pressed="' + (selected === u.id) + '"' : '') +
                '><img src="' +
                esc(u.icon || 'avatar.svg') +
                '" alt=""><b>' +
                esc(u.name) +
                '</b></button>',
        )
        .join('');
}
export function renderUserChoice() {
    const selected = $('reservationUser').value;
    $('reservationCards').innerHTML = cards('data-reservation-user', selected);
    $('reservationFavoriteLabel').hidden = selected === 'guest';
    $('reservationFavorite').disabled = selected === 'guest';
    const songId = $('actionConfirmDialog').dataset.favoriteSong;
    $('reservationFavorite').checked = Boolean(
        db.users?.find((u) => u.id === selected)?.favorites?.includes(songId),
    );
}
function renderDetail() {
    const u = db.users?.find((u) => u.id === editing);
    if (!u) {
        editing = 'guest';
        return renderDetail();
    }
    const settingsButton = $('userDetailSettings');
    settingsButton?.remove();
    const detail = $('userDetail');
    const previous = detail.dataset.user === u.id ? $('profileView')?.value : null;
    detail.dataset.user = u.id;
    const history = userHistory(db.history, u.id),
        range = userRange(history);
    $('userDetail').innerHTML =
        '<img class="user-icon" src="' +
        esc(u.icon || 'avatar.svg') +
        '" alt=""><h1>' +
        esc(u.name) +
        uiText('users-ui.ed2916e0355c') +
        history.length +
        uiText('users-ui.02987640bada') +
        (u.settings?.guide ? 'ON' : 'OFF') +
        '</p><p class="user-range">' +
        (range
            ? uiText('users-ui.f5d3471aa444') + noteName(range[0]) + ' ～ ' + noteName(range[1])
            : uiText('users-ui.408c62534ff2')) +
        uiText('users-ui.1114d93f5700') +
        recommendations(db.songs, history)
            .map(
                (s) =>
                    '<button class="song song-card" data-profile-song="' +
                    esc(s.id) +
                    '"><b>' +
                    esc(s.title) +
                    '</b><small>' +
                    esc(s.artist || '') +
                    '</small></button>',
            )
            .join('') +
        '</div><div id="profileHistoryList" hidden>' +
        history
            .slice(0, 30)
            .map(
                (h) =>
                    '<button type="button" class="song song-card" data-profile-song="' +
                    esc(h.songId || '') +
                    '" ' +
                    (!db.songs.some((s) => s.id === h.songId) ? 'disabled' : '') +
                    '><b>' +
                    esc(h.song) +
                    '</b><small>' +
                    esc(h.artist || '') +
                    ' · ' +
                    new Date(h.date).toLocaleDateString(document.documentElement.lang) +
                    ' · ' +
                    (h.results
                        ?.filter((r) => r.result?.valid)
                        .map((r) => r.result.score.toFixed(2) + uiText('users-ui.08dddeac1319'))
                        .join(' / ') || uiText('users-ui.64d93985350f')) +
                    '</small></button>',
            )
            .join('') +
        '</div>';
    const favoriteRoot = document.createElement('div');
    favoriteRoot.id = 'profileFavoriteList';
    favoriteRoot.className = 'profile-songs';
    favoriteRoot.innerHTML =
        db.songs
            .filter((s) => u.favorites?.includes(s.id))
            .map(
                (s) =>
                    '<button class="song song-card" data-profile-song="' +
                    esc(s.id) +
                    '"><b>' +
                    esc(s.title) +
                    '</b><small>' +
                    esc(s.artist || '') +
                    '</small></button>',
            )
            .join('') || uiText('users-ui.cafa03f15941');
    $('userDetail').append(favoriteRoot);
    $('profileView').value = previous || 'recommendations';
    for (const id of ['profileHistoryList', 'profileRecommendedList']) {
        if (!$(id).children.length)
            $(id).innerHTML = uiText(
                id === 'profileHistoryList' ? 'app.52f30b782ace' : 'touch.noSuggestions',
            );
    }
    $('profileView').onchange = () => {
        $('profileRecommendedList').hidden = $('profileView').value !== 'recommendations';
        $('profileHistoryList').hidden = $('profileView').value !== 'history';
        $('profileFavoriteList').hidden = $('profileView').value !== 'favorites';
    };
    if (u.id === 'guest') {
        $('userDetail').querySelector('.user-range')?.remove();
        $('profileView').querySelector('[value="recommendations"]')?.remove();
        $('profileView').querySelector('[value="favorites"]')?.remove();
        $('profileRecommendedList').replaceChildren();
        $('profileFavoriteList').replaceChildren();
        $('profileView').value = 'history';
    }
    $('profileView').onchange();
    const viewSelect = $('profileView');
    const buttons = document.createElement('div');
    buttons.className = 'profile-view-buttons';
    for (const option of viewSelect.options) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = option.textContent;
        const refresh = () => {
            for (const sibling of buttons.children) {
                const chosen = sibling.dataset.profileView === viewSelect.value;
                sibling.classList.toggle('selected', chosen);
                sibling.setAttribute('aria-pressed', String(chosen));
            }
        };
        button.dataset.profileView = option.value;
        button.onclick = () => {
            viewSelect.value = option.value;
            viewSelect.onchange();
            refresh();
        };
        buttons.append(button);
        button.classList.toggle('selected', option.value === viewSelect.value);
        button.setAttribute('aria-pressed', String(option.value === viewSelect.value));
    }
    viewSelect.hidden = true;
    viewSelect.after(buttons);
    const aside = document.createElement('aside');
    aside.className = 'profile-summary';
    const content = document.createElement('div');
    content.className = 'profile-content';
    for (const node of [...$('userDetail').children]) {
        if (
            ['profileRecommendedList', 'profileHistoryList', 'profileFavoriteList'].includes(
                node.id,
            )
        )
            content.append(node);
        else aside.append(node);
    }
    content.prepend(buttons);
    if (settingsButton) aside.append(settingsButton);
    $('userDetail').replaceChildren(aside, content);
}
function renderPage() {
    $('userCards').innerHTML = cards('data-user-detail') + uiText('users-ui.e5d6e77d9c80');
    renderDetail();
}
function renderSettings() {
    const u = db.users.find((u) => u.id === editing) || db.users[0];
    $('profileSelect').innerHTML = userOptions(u.id);
    $('profileName').value = u.name;
    $('profileName').disabled = u.id === 'guest';
    $('profileGuide').checked = Boolean(u.settings?.guide);
    $('profileIcon').src = u.icon || 'avatar.svg';
    $('profileDelete').disabled = u.id === 'guest';
    $('profileIconFile').value = '';
}
export function configureUsers(view) {
    showView = view;
    renderPage();
}
$('usersButton').onclick = () => {
    renderPage();
    showView('users');
};
$('userDetailBack').onclick = () => {
    showView('users');
    [...$('userCards').children].find((card) => card.dataset.userDetail === editing)?.focus();
};
$('userDetailSettings').onclick = () => {
    renderSettings();
    $('newProfileName').parentElement.hidden = true;
    $('profileAdd').hidden = true;
    $('usersDialog').showModal();
};
document.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.userDetail) {
        editing = b.dataset.userDetail;
        renderDetail();
        showView('userDetail');
    }
    if (b.id === 'userAddCard') {
        editing = 'guest';
        renderSettings();
        $('newProfileName').parentElement.hidden = false;
        $('profileAdd').hidden = false;
        $('usersDialog').showModal();
        $('newProfileName').focus();
    }
    if (b.dataset.reservationUser) {
        $('reservationUser').value = b.dataset.reservationUser;
        renderUserChoice();
        if (db.users.find((u) => u.id === b.dataset.reservationUser)?.settings?.guide)
            $('reservationGuide').checked = true;
    }
});
$('profileAdd').onclick = async () => {
    const name = $('newProfileName').value.trim();
    if (!name) return toast(uiText('users-ui.835ae6c1cecf'));
    const id = crypto.randomUUID();
    await change('user', { user: { id, name, settings: {} } });
    editing = id;
    $('newProfileName').value = '';
    renderSettings();
    toast(uiText('users-ui.7b918bfbf3f7'));
};
$('profileSave').onclick = async () => {
    try {
        const old = db.users.find((u) => u.id === editing);
        let icon = old?.icon || '';
        const file = $('profileIconFile').files[0];
        if (file) {
            if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 8 * 1024 ** 2)
                throw Error(uiText('users-ui.4e89419ba59d'));
            icon = (
                await api('/api/upload?name=' + encodeURIComponent(file.name), {
                    method: 'POST',
                    body: file,
                })
            ).url;
        }
        await change('user', {
            user: {
                ...old,
                id: editing,
                name: $('profileName').value,
                icon,
                settings: { guide: $('profileGuide').checked },
            },
        });
        renderSettings();
        toast(uiText('users-ui.d118083bc5a7'));
    } catch (e) {
        toast(e.message);
    }
};
$('profileDelete').onclick = async () => {
    if (editing === 'guest') return;
    if (await confirmMenu(uiText('users-ui.e8309d298ba0'))) {
        await change('deleteUser', { id: editing });
        editing = 'guest';
        $('usersDialog').close();
        renderPage();
        showView('users');
    }
};
$('profileClearHistory').onclick = async () => {
    if (await confirmMenu(uiText('users-ui.6f1df905679d'))) {
        await change('clearHistory', { userId: editing });
        renderDetail();
        toast(uiText('users-ui.05e5a656ba04'));
    }
};
$('roomButton').onclick = async () => {
    try {
        const d = await api('/api/room');
        const root = $('roomLinks');
        if (!d.links.length) {
            root.innerHTML = uiText('users-ui.54ec7eeb6a1d');
        } else {
            root.innerHTML =
                uiText('users-ui.55cf9d45c119') +
                d.links
                    .map(
                        (x, i) =>
                            '<option value="' +
                            i +
                            '">' +
                            esc(x.ip || x.url.split('#')[0]) +
                            (x.global ? uiText('users-ui.708396d36dfb') : '') +
                            '</option>',
                    )
                    .join('') +
                '</select></label><p id="roomWarning" class="warning"></p>';
            const select = $('roomAddressSelector'),
                update = () => {
                    const x = d.links[Number(select.value)];
                    $('roomQr').src = x.qr;
                    $('roomUrl').href = x.url;
                    $('roomWarning').textContent = x.global ? uiText('users-ui.4c74acc02993') : '';
                };
            select.onchange = update;
            update();
        }
        $('roomDialog').showModal();
    } catch (e) {
        toast(e.message);
    }
};
window.addEventListener('librarychange', () => {
    renderPage();
    if ($('usersDialog').open) renderSettings();
});

$('reservationFavorite').onchange = async () => {
    const input = $('reservationFavorite'),
        songId = $('actionConfirmDialog').dataset.favoriteSong,
        userId = $('reservationUser').value;
    if (!songId || userId === 'guest') return;
    input.disabled = true;
    try {
        await change('favorite', { songId, userId, enabled: input.checked });
        toast(input.checked ? uiText('users-ui.aea6d76c5df0') : uiText('users-ui.faf573c827aa'));
    } catch (e) {
        toast(e.message);
        renderUserChoice();
    } finally {
        input.disabled = $('reservationUser').value === 'guest';
    }
};
