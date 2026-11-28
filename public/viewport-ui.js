import { t as uiText } from './i18n.js';
// SPDX-License-Identifier: GPL-3.0-only
// Unbounded lists use pages, so screen fitting never discards songs or users.
const lists = ['queue', 'userCards', 'reservationCards'];
const scrollingLists = [
    'library',
    'recommendationList',
    'history',
    'discoveryItems',
    'profileRecommendedList',
    'profileHistoryList',
    'profileFavoriteList',
    'lyricsPreview',
    'remoteLyricsText',
];
let pending = false;
const states = new Map();
const signature = (root) =>
    [...root.children]
        .map((item) => item.dataset.song || item.dataset.artist || item.textContent)
        .join('\n');
function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
        pending = false;
        fitLists();
        fitPages();
        fitScrollingLists();
    });
}
function fitLists() {
    for (const id of lists) {
        const root = document.getElementById(id);
        if (!root || !root.getClientRects().length) {
            const state = states.get(id);
            if (state) state.pager.hidden = true;
            continue;
        }
        let state = states.get(id);
        if (!state) {
            const pager = document.createElement('div');
            pager.className = 'viewport-pages';
            const prev = document.createElement('button'),
                next = document.createElement('button'),
                label = document.createElement('span');
            prev.textContent = uiText('viewport-ui.0d763f9f078d');
            next.textContent = uiText('viewport-ui.68d6e00e0b30');
            pager.append(prev, label, next);
            root.after(pager);
            state = { page: 0, pager, prev, next, label };
            states.set(id, state);
            prev.onclick = () => {
                state.page--;
                schedule();
            };
            next.onclick = () => {
                state.page++;
                schedule();
            };
        }
        if (state.pager.previousElementSibling !== root) root.after(state.pager);
        const current = signature(root);
        if (state.signature !== undefined && state.signature !== current) state.page = 0;
        state.signature = current;
        const items = [...root.children];
        for (const item of items) item.removeAttribute('data-page-hidden');
        const top = root.getBoundingClientRect().top,
            first = items[0],
            style = getComputedStyle(root),
            gap = parseFloat(style.rowGap) || 12;
        const columns =
            style.display === 'grid'
                ? style.gridTemplateColumns.split(' ').length
                : style.display === 'flex' && style.flexDirection === 'row'
                  ? Math.max(
                        1,
                        Math.floor(
                            (root.clientWidth + gap) /
                                ((first?.getBoundingClientRect().width || 160) + gap),
                        ),
                    )
                  : 1;
        const itemHeight = Math.max(1, ...items.map((item) => item.getBoundingClientRect().height)),
            available = Math.max(
                itemHeight,
                id === 'recommendationList'
                    ? root.parentElement.getBoundingClientRect().bottom - top - 8
                    : innerHeight - top - 85,
            );
        const count = Math.max(columns, Math.floor(available / (itemHeight + gap)) * columns),
            pages = Math.max(1, Math.ceil(items.length / count));
        state.page = Math.max(0, Math.min(pages - 1, state.page));
        items.forEach(
            (item, i) =>
                (item.dataset.pageHidden = String(
                    i < state.page * count || i >= (state.page + 1) * count,
                )),
        );
        state.pager.hidden = pages <= 1;
        state.label.textContent = state.page + 1 + ' / ' + pages;
        state.prev.disabled = state.page === 0;
        state.next.disabled = state.page === pages - 1;
    }
}
function fitPages() {
    for (const id of ['touchHome', 'songPage', 'playerPanel', 'userDetailPage']) {
        const root = document.getElementById(id);
        if (!root || !root.getClientRects().length) continue;
        if (id === 'userDetailPage' || id === 'songPage') {
            root.style.zoom = '1';
            root.style.height =
                Math.max(200, innerHeight - root.getBoundingClientRect().top - 16) + 'px';
            continue;
        }
        if (id === 'playerPanel' && !document.body.classList.contains('touch-mode')) continue;
        root.style.zoom = '1';
        const rect = root.getBoundingClientRect(),
            room = innerHeight - rect.top - 40;
        if (rect.height > room && room > 100)
            root.style.zoom = String(Math.min(1, room / rect.height));
    }
}
function fitScrollingLists() {
    for (const id of scrollingLists) {
        const root = document.getElementById(id);
        if (!root || !root.getClientRects().length) continue;
        if (id === 'recommendationList') {
            root.style.maxHeight = 'none';
            continue;
        }
        root.style.maxHeight =
            Math.max(160, innerHeight - root.getBoundingClientRect().top - 60) + 'px';
    }
}
for (const id of [...lists, ...scrollingLists]) {
    const root = document.getElementById(id);
    if (root) new MutationObserver(schedule).observe(root, { childList: true });
}
window.addEventListener('resize', schedule);
window.addEventListener('viewchange', schedule);
window.addEventListener('librarychange', schedule);
document.addEventListener('change', schedule);
document.addEventListener('click', () => schedule());
schedule();
