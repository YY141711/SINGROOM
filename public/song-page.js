import { t as uiText } from './i18n.js';
import { songStatus } from './song-status.js';
// SPDX-License-Identifier: GPL-3.0-only
import { durationLabel, versionsFor } from './song-info-model.js';
import { currentUser } from './users-ui.js';
import { $, db, toast, api, change } from './shared.js';
import { esc, effectiveCues, vocalBounds, rubyHTML, parseCaptions } from './model.js';
import { personKey, genreOf, parseTags } from './catalog.js';
import { keyValue } from './room-model.js';
import { openEditor } from './editor.js';
let backgroundFiles = [];
const favoriteButton = document.createElement('button');
favoriteButton.type = 'button';
favoriteButton.id = 'detailFavorite';
favoriteButton.textContent = uiText('song.favorite');
$('detailEdit').parentElement.append(favoriteButton);
favoriteButton.onclick = () => {
    const dialog = document.createElement('dialog');
    const heading = document.createElement('h2');
    heading.textContent = uiText('song.favorite.choose');
    dialog.append(heading);
    for (const user of (db.users || []).filter((user) => user.id !== 'guest')) {
        const button = document.createElement('button');
        button.type = 'button';
        const enabled = !user.favorites?.includes(currentId);
        button.textContent =
            user.name + ' · ' + uiText(enabled ? 'song.favorite' : 'song.favorite.remove');
        button.onclick = async () => {
            button.disabled = true;
            try {
                await change('favorite', { userId: user.id, songId: currentId, enabled });
                dialog.close();
            } catch (error) {
                toast(error.message);
                button.disabled = false;
            }
        };
        dialog.append(button);
    }
    const close = document.createElement('button');
    close.textContent = uiText('common.close');
    close.onclick = () => dialog.close();
    dialog.append(close);
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    document.body.append(dialog);
    dialog.showModal();
};
let actions,
    currentId = null,
    key = 0,
    guideLevel = 0.18,
    previewYT = null,
    previewTimer = null,
    previewSession = 0,
    returnView = 'search',
    songTrail = [];
export function configureSongPage(callbacks) {
    actions = callbacks;
}
export function openSongPage(id, back = 'search') {
    if (back === 'song' && currentId) songTrail.push({ id: currentId, back: returnView });
    else songTrail = [];
    returnView = back;
    const s = db.songs.find((s) => s.id === id);
    if (!s) return;
    currentId = id;
    guideLevel = 0.18;
    $('detailGuide').checked = guideLevel > 0;
    key = keyValue(s.defaultKey);
    renderSongPage();
    actions.view('song');
    api('/api/backgrounds')
        .then((files) => {
            backgroundFiles = files;
            if (currentId === id)
                $('detailStatus').innerHTML = songStatus(s, files)
                    .map(
                        (x) =>
                            '<span class="badge ' +
                            (x.warning ? 'edit-recommended' : '') +
                            '">' +
                            esc(x.label) +
                            '</span>',
                    )
                    .join('');
        })
        .catch(() => {});
}
export function renderSongPage() {
    const s = db.songs.find((s) => s.id === currentId);
    if (!s) {
        if (currentId) {
            currentId = null;
            actions.view('search');
        }
        return;
    }
    $('detailTitle').textContent = s.title;
    favoriteButton.disabled = !(db.users || []).some((user) => user.id !== 'guest');
    $('detailArtist').textContent =
        (s.artist || uiText('song-page.fa3d7f5db4de'));
    $('detailArtist').disabled = !s.artist;
    $('detailCredits').innerHTML = [
        [uiText('song-page.633f6620b449'), s.composer],
        [uiText('song-page.1bf8258367c1'), s.lyricist],
        [uiText('song-page.62ef900a8f5d'), s.year],
    ]
        .filter(([, value]) => value)
        .map(
            ([k, v]) =>
                '<div><dt>' +
                k +
                '</dt><dd>' +
                esc(v || uiText('song-page.621330591694')) +
                '</dd></div>',
        )
        .join('');
    $('detailTags').textContent = [genreOf(s), ...parseTags(s.tags).map((t) => '#' + t)].join(
        ' · ',
    );
    $('detailStatus').innerHTML = songStatus(s, backgroundFiles)
        .map(
            (x) =>
                '<span class="badge ' +
                (x.warning ? 'edit-recommended' : '') +
                '">' +
                esc(x.label) +
                '</span>',
        )
        .join('');
    $('detailDuration').textContent = uiText('song-page.f70ca1c13e38') + durationLabel(s.duration);
    $('detailMemo').hidden = true;
    $('detailMemoText').textContent = s.notesMemo || '';
    renderVersions(s);
    $('detailKey').textContent = key > 0 ? '+' + key : key;
    $('detailKeyRange').value = key;
    for (const b of $('detailGuideLevels').querySelectorAll('button'))
        b.setAttribute(
            'aria-pressed',
            Number(b.dataset.guideLevel) === guideLevel ? 'true' : 'false',
        );
}
$('songBack').onclick = () => {
    const previous = songTrail.pop();
    if (returnView === 'song' && previous) {
        currentId = previous.id;
        returnView = previous.back;
        key = keyValue(db.songs.find((s) => s.id === currentId)?.defaultKey);
        renderSongPage();
    } else actions.view(returnView === 'song' ? 'search' : returnView);
};
$('detailArtist').onclick = () => {
    const s = db.songs.find((s) => s.id === currentId);
    if (s?.artist) actions.artist(personKey(s.artist));
};
$('detailKeyDown').onclick = () => {
    key = keyValue(key - 1);
    renderSongPage();
};
$('detailKeyUp').onclick = () => {
    key = keyValue(key + 1);
    renderSongPage();
};
$('detailOriginal').onclick = () => {
    key = 0;
    renderSongPage();
};
for (const [id, cmd, priority] of [
    ['detailReserve', 'queue', false],
    ['detailPriority', 'queue', true],
    ['detailReserveOriginal', 'queue', false],
])
    $(id).onclick = () =>
        actions.dispatch(cmd, {
            songId: currentId,
            key: id === 'detailReserveOriginal' ? 0 : key,
            priority,
            guide: guideLevel > 0,
            guideLevel,
        });
$('detailEdit').onclick = () => openEditor(db.songs.find((s) => s.id === currentId));
function clearPreview() {
    previewSession++;
    clearInterval(previewTimer);
    $('openingMedia').pause();
    $('openingMedia').removeAttribute('src');
    $('openingMedia').load();
    previewYT?.destroy();
    previewYT = null;
    $('openingYouTubeWrap').replaceChildren(
        Object.assign(document.createElement('div'), { id: 'openingYouTube' }),
    );
}
function closePreview() {
    clearPreview();
    $('songPreviewDialog').close();
}
$('closeSongPreview').onclick = closePreview;
$('songPreviewDialog').oncancel = (e) => {
    e.preventDefault();
    closePreview();
};
async function preview(opening) {
    clearPreview();
    const token = previewSession,
        s = db.songs.find((s) => s.id === currentId);
    if (!s) return;
    $('songPreviewTitle').textContent =
        s.title +
        ' · ' +
        (opening ? uiText('song-page.2c63c54e2e00') : uiText('song-page.9c82450f405c'));
    $('openingMedia').hidden = true;
    $('openingYouTubeWrap').hidden = true;
    $('lyricsPreview').hidden = opening;
    $('lyricsPreview').innerHTML = '';
    $('openingText').textContent = '';
    $('songPreviewStatus').textContent = '';
    $('songPreviewDialog').showModal();
    const cues = (s.cues || parseCaptions(s.lyricText)).filter((c) => c.kind !== 'line-reset');
    if (!opening) {
        $('lyricsPreview').innerHTML = cues.length
            ? cues.map((c) => '<p>' + rubyHTML(c, s.furigana !== false) + '</p>').join('')
            : uiText('song-page.a017b6b6c45e');
        return;
    }
    const start = Math.max(0, vocalBounds(s).start),
        first = effectiveCues(s)[0];
    $('openingText').textContent = first?.text || uiText('song-page.ea41af315118');
    $('songPreviewStatus').textContent = start.toFixed(1) + uiText('song-page.7749ba91bc69');
    let source = s.analysisSource || s;
    try {
        if (source.type !== 'file') throw Error(uiText('song-page.63f560db99c2'));
        if (source.url) {
            const m = $('openingMedia');
            m.hidden = false;
            m.src = source.url;
            m.onloadedmetadata = () => {
                m.currentTime = Math.min(start, m.duration || start);
            };
            m.onerror = () => {
                $('songPreviewStatus').textContent = uiText('song-page.96c5f9569cce');
            };
            m.onplay = () => {
                if (m.currentTime < start || m.currentTime >= start + 15) m.currentTime = start;
            };
            previewTimer = setInterval(() => {
                if (m.currentTime >= start + 15) m.pause();
            }, 100);
            m.load();
        } else toast(uiText('song-page.691fb24999a0'));
    } catch (e) {
        if (token === previewSession) $('songPreviewStatus').textContent = e.message;
    }
}
$('detailOpening').onclick = () => preview(true);
$('detailLyrics').onclick = () => preview(false);

function renderVersions(s) {
    $('detailRegisterVersion')?.remove();
    const root = $('detailVersions');
    root.innerHTML = '';
    const parent = db.songs.find((p) => p.id === s.originalSongId);
    if (parent || s.originalSong) {
        const p = parent || s.originalSong;
        const b = document.createElement(parent ? 'button' : 'p');
        b.textContent = uiText('song-page.975f76399da2') + p.title + ' / ' + (p.artist || '');
        if (parent) b.onclick = () => openSongPage(parent.id, 'song');
        root.append(b);
    }
    if (s.versionLabel) {
        const p = document.createElement('p');
        p.textContent = uiText('song-page.d59dde7ae3d7') + s.versionLabel;
        root.append(p);
    }
    for (const v of versionsFor(s, db.songs)) {
        const b = document.createElement('button');
        b.textContent =
            (v.versionLabel || uiText('song-page.14d21f6d326b')) +
            '：' +
            v.title +
            ' / ' +
            (v.artist || '');
        b.onclick = () => openSongPage(v.id, 'song');
        root.append(b);
    }
    if (!s.originalSongId && !s.originalSong) {
        const b = document.createElement('button');
        b.id = 'detailRegisterVersion';
        b.className = 'subtle';
        b.textContent = uiText('song-page.3ad67c9be4d3');
        b.onclick = () => {
            $('versionSong').innerHTML = db.songs
                .filter(
                    (v) => v.id !== s.id && !v.originalSongId && !versionsFor(v, db.songs).length,
                )
                .map(
                    (v) =>
                        '<option value="' +
                        esc(v.id) +
                        '">' +
                        esc(v.title + ' / ' + (v.artist || '')) +
                        '</option>',
                )
                .join('');
            $('newVersionLabel').value = '';
            $('versionStatus').textContent = '';
            $('versionDialog').showModal();
        };
        $('detailEdit').after(b);
    }
}
$('saveVersion').onclick = async () => {
    try {
        const { change } = await import('./shared.js');
        await change('versionLink', {
            parentId: currentId,
            childId: $('versionSong').value,
            label: $('newVersionLabel').value,
        });
        $('versionDialog').close();
        renderSongPage();
    } catch (e) {
        $('versionStatus').textContent = e.message;
    }
};

$('detailKeyRange').oninput = () => {
    key = keyValue($('detailKeyRange').value);
    renderSongPage();
};
$('detailGuideLevels').onclick = (e) => {
    const b = e.target.closest('[data-guide-level]');
    if (!b) return;
    guideLevel = Number(b.dataset.guideLevel);
    $('detailGuide').checked = guideLevel > 0;
    renderSongPage();
};
