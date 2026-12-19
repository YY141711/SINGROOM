// SPDX-License-Identifier: GPL-3.0-only
import { setupRoomBar } from './room-bar.js';
import { t as uiText } from './i18n.js';
import { scoringPolicy } from './scoring-policy.js';
import { openScoringPage, configureScoringPage } from './scoring-page.js';
import { aiResultHTML } from './ai-scoring-ui.js';
import { configureStagePreview, receiveTimelinePreview } from './timeline-stage-preview.js';
import { guideAvailability } from './guide-model.js';
import { needsLocalEdit } from './song-status.js';
import { markSVG } from './technique-marks.js';
import { changedSettings, conflictingSettings, keepRemote } from './studio-changes.js';
import { bgmValues, openBgmSettings, saveBgmSettings } from './bgm-ui.js';
import { combineResults } from './performance-model.js';
import { keyboardCells, modifyKana } from './search-keyboard-model.js';
import { durationLabel, dateLabel } from './song-info-model.js';
import './setup-ui.js';
import './update-ui.js';
import './cache-ui.js';
import './menu-ui.js';
import './genre-settings.js';
import './sections.js';
import './settings-sidebar.js';
import './editor-workspace.js';
import './viewport-ui.js';
import { startIntroduction } from './introduction-ui.js';
import { setupDiscovery } from './discovery.js';
import {
    currentUser,
    userName,
    userOptions,
    configureUsers,
    renderUserChoice,
} from './users-ui.js';
import { animateResults } from './results.js';
import { stopMicTest } from './mic-test.js';
import { setupLeakCalibration } from './leak-calibration-ui.js';
import { playbackEnvironment } from './accompaniment-leak.js';
import { sortedSongs, searchPresentation, KANA_ROWS } from './room-model.js';
import { configureSongPage, openSongPage, renderSongPage } from './song-page.js';
import { refreshAssets, assetSettings } from './assets-ui.js';
import { $, db, api, change, reload, toast, channel } from './shared.js';
import { matches, esc, parseCaptions, effectiveCues, rubyHTML } from './model.js';
import {
    allGenres,
    GENRES,
    genreOf,
    parseTags,
    knownTags,
    catalogMatches,
    people,
    personMatches,
    personKey,
    songsForArtist,
} from './catalog.js';
import { randomRecommendations, isUnsearched } from './search-utils.js';
import { openEditor } from './editor.js';
import { Player, resultHTML } from './player.js';
const touch = new URLSearchParams(location.search).has('touch');
document.body.classList.toggle('touch-mode', touch);
if (touch) setupRoomBar();
if (!touch) {
    const heartbeat = () => api('/api/heartbeat', { method: 'POST' }).catch(() => {});
    heartbeat();
    setInterval(heartbeat, 10000);
}
let selectedArtist = '',
    previousSearch = null,
    recommendationIds = [],
    keyboardOpen = true,
    cancelReservation = null;
$('searchField').value = 'title';
let view = touch ? 'home' : 'remote',
    state = {
        phase: 'idle',
        queue: [],
        time: 0,
        duration: 0,
        key: 0,
        scoring: db.settings.scoring !== false,
    },
    kana = true,
    readingMigration = false;
let lastQueueMarkup;
let pendingAction = null;
const player = touch
    ? null
    : new Player((s) => {
          state = s;
          updateState();
          channel.postMessage({ type: 'state', state: s });
      });
setupLeakCalibration(player);
window.addEventListener('unhandledrejection', (e) => {
    toast(e.reason?.message || String(e.reason));
    e.preventDefault();
});
let commandChain = Promise.resolve();
function executeCommand(cmd, value) {
    if (!['mix', 'playbackEnvironment'].includes(cmd))
        return player.command(cmd, value).catch((e) => toast(e.message));
    commandChain = commandChain
        .then(() => player.command(cmd, value))
        .catch((e) => toast(e.message));
    return commandChain;
}
function sendCommand(cmd, value) {
    if (touch) channel.postMessage({ type: 'command', cmd, value });
    else executeCommand(cmd, value);
}
function dispatch(cmd, value) {
    const labels = {
        queue: uiText('app.f142e416fe69'),
        stop: uiText('app.eaa594aa4a53'),
        restart: uiText('app.6d97b146c87b'),
        next: uiText('app.fc482484de26'),
        moveQueue: uiText('app.e908dd5b16d1'),
    };
    if (!labels[cmd]) return sendCommand(cmd, value);
    if (cmd === 'queue')
        value =
            typeof value === 'string'
                ? { songId: value, userId: currentUser() }
                : { ...value, userId: currentUser() };
    if ($('actionConfirmDialog').open) return;
    if (cmd === 'moveQueue') {
        const index = state.queue.findIndex((entry) => entry.id === value.id);
        const neighbor = state.queue[index + value.delta];
        if (index < 0 || !neighbor) return toast(uiText('touch.queueChanged'), false);
        value = { ...value, neighborId: neighbor.id, songId: state.queue[index].songId };
    }
    pendingAction = { cmd, value };
    $('reservationUserLabel').hidden = cmd !== 'queue';
    $('reservationFavoriteLabel').hidden = cmd !== 'queue';
    $('actionConfirmDialog').dataset.favoriteSong =
        cmd === 'queue' ? (typeof value === 'string' ? value : value?.songId) || '' : '';
    $('reservationGuideLabel').hidden = true;
    $('actionConfirmYes').textContent =
        cmd === 'queue' ? uiText('app.5e92ec80e371') : uiText('app.2172de6bb468');
    $('reservationGuide').checked = Boolean(value?.guide);
    $('reservationUser').innerHTML = userOptions();
    renderUserChoice();
    const song = db.songs.find((s) => s.id === (typeof value === 'string' ? value : value?.songId));
    $('actionConfirmHeading').textContent = labels[cmd];
    $('actionConfirmText').textContent =
        cmd === 'queue'
            ? (song?.title || '') +
              ' / ' +
              (song?.artist || uiText('app.fa3d7f5db4de')) +
              ' · KEY ' +
              (value?.key || 0) +
              (value?.priority ? uiText('app.2148df98eb5d') : '')
            : cmd === 'moveQueue'
              ? (song?.title || '') +
                ' · ' +
                uiText('app.761c5a61621a') +
                (value.delta < 0 ? uiText('app.7e9eed32355d') : uiText('app.22e150d7c29c')) +
                uiText('app.106a2fbdd59b')
              : state.title || uiText('app.78c4fac6933b');
    $('actionConfirmDialog').showModal();
}
$('actionConfirmYes').onclick = () => {
    const action = pendingAction;
    if (action?.cmd === 'queue') {
        action.value.userId = $('reservationUser').value;
    }
    pendingAction = null;
    $('actionConfirmDialog').close();
    if (action) sendCommand(action.cmd, action.value);
};
$('actionConfirmDialog').addEventListener('close', () => {
    pendingAction = null;
});

if (!touch) configureStagePreview(() => player.phase === 'idle');
channel.onmessage = async ({ data: d }) => {
    if (d.type === 'preview' && !touch) receiveTimelinePreview(d);
    if (d.type === 'notice' && !touch) toast(d.message, false);
    if (d.type === 'command' && !touch) await executeCommand(d.cmd, d.value);
    if (d.type === 'hello' && !touch) player.publish();
    if (d.type === 'state' && touch) {
        if (d.state.waitingForAudio && !state.waitingForAudio) toast(uiText('playback.waiting'));
        state = d.state;
        updateState();
    }
    if (d.type === 'refresh') {
        await reload();
        window.dispatchEvent(new Event('librarychange'));
    }
};
channel.postMessage({ type: 'hello' });
function fmt(t) {
    return Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
}
function updateState() {
    if (!$('queue')) return;
    $('queueCount').textContent = state.queue.length;
    $('currentTitle').textContent = state.title || '';
    $('playState').textContent = {
        idle: uiText('app.2f3ee0fc0581'),
        preparing: state.waitingForAudio ? uiText('playback.waiting') : uiText('app.9e305eab23dd'),
        intro: uiText('app.03b8bef75d26'),
        playing: uiText('app.d89768c45701'),
        results: uiText('app.7db6c5deccd9'),
        ending: uiText('app.4dbd1ca9d610'),
    }[state.phase];
    if (touch) {
        const next = state.queue[0];
        $('deskPhase').textContent = state.title ? $('playState').textContent : uiText('room.playing');
        $('nowPlaying').textContent = state.title || uiText('app.2f3ee0fc0581');
        $('deskNext').textContent = next
            ? db.songs.find((song) => song.id === next.songId)?.title || uiText('app.d758cf179dd6')
            : uiText('room.empty');
    }
    $('elapsed').textContent = fmt(state.time || 0);
    $('duration').textContent = fmt(state.duration || 0);
    $('seek').max = state.duration || 100;
    if (document.activeElement !== $('seek')) $('seek').value = state.time || 0;
    $('key').textContent = state.key > 0 ? '+' + state.key : state.key;
    const queueMarkup =
        state.queue
            .map(
                (entry, i) =>
                    '<div class="queue-item"><b>' +
                    String(i + 1).padStart(2, '0') +
                    '</b><span>' +
                    esc(
                        db.songs.find((s) => s.id === entry.songId)?.title ||
                            uiText('app.d758cf179dd6'),
                    ) +
                    '<small>' +
                    esc(
                        db.songs.find((s) => s.id === entry.songId)?.artist ||
                            uiText('app.fa3d7f5db4de'),
                    ) +
                    '</small></span><button aria-label="' +
                    (i + 1) +
                    uiText('app.b771590cf49a') +
                    esc(entry.id) +
                    '" data-delta="-1" ' +
                    (!i ? 'disabled' : '') +
                    '>↑</button><button aria-label="' +
                    (i + 1) +
                    uiText('app.41d2a6d7f1cd') +
                    esc(entry.id) +
                    '" data-delta="1" ' +
                    (i === state.queue.length - 1 ? 'disabled' : '') +
                    '>↓</button><button data-remove="' +
                    esc(entry.id) +
                    uiText('app.6c446fd7e8bd'),
            )
            .join('') || uiText('app.775373b91dbc');
    // 再生時刻の通知だけで予約操作のフォーカスを失わないようにする。
    if (queueMarkup === lastQueueMarkup) return;
    const move = pendingAction?.cmd === 'moveQueue' ? pendingAction.value : null;
    const dialog = move ? $('actionConfirmDialog') : $('queueCancelDialog');
    const pendingId = move?.id || cancelReservation;
    if (pendingId && dialog.open) {
        const index = state.queue.findIndex((entry) => entry.id === pendingId);
        if (index < 0 || (move && state.queue[index + move.delta]?.id !== move.neighborId)) {
            if (move) pendingAction = null;
            else cancelReservation = null;
            dialog.close();
            toast(uiText('touch.queueChanged'), false);
        }
    }
    const list = $('queue');
    const active = list.contains(document.activeElement) ? document.activeElement : null;
    const row = active?.closest('.queue-item');
    const index = [...list.children].indexOf(row);
    list.innerHTML = queueMarkup;
    lastQueueMarkup = queueMarkup;
    if (index < 0) return;
    const id = active.dataset.move || active.dataset.remove;
    const target = [...list.querySelectorAll('button:enabled')].find(
        (button) =>
            (button.dataset.move || button.dataset.remove) === id &&
            button.dataset.delta === active.dataset.delta,
    );
    const fallback = list.children[Math.min(index, list.children.length - 1)];
    const sameRow = [...list.querySelectorAll('[data-remove]')]
        .find((button) => button.dataset.remove === id)
        ?.closest('.queue-item');
    (
        target ||
        (sameRow || fallback)?.querySelector('button:enabled') ||
        document.querySelector('#roomBar [data-view="queue"]')
    )?.focus();
}
function songCards(songs) {
    return (
        sortedSongs(songs, $('songSort').value, db.songs)
            .map(
                (s) =>
                    '<button class="song song-card" data-song="' +
                    esc(s.id) +
                    '"><span class="badge">' +
                    (s.notes?.length ? uiText('app.41deba902ed0') : uiText('app.9593b2c5a1b8')) +
                    '</span>' +
                    (needsLocalEdit(s) ? uiText('app.c2c477a3023b') : '') +
                    '<b>' +
                    esc(s.title) +
                    '</b><small>' +
                    esc(s.artist || uiText('app.fa3d7f5db4de')) +
                    ' · ' +
                    durationLabel(s.duration) +
                    '</small><span class="song-category">' +
                    esc(genreOf(s)) +
                    '</span><span class="card-chevron">›</span></button>',
            )
            .join('') || uiText('app.e7d45440730a')
    );
}
function render() {
    const currentGenre = $('genreFilter').value;
    $('genreFilter').innerHTML =
        uiText('app.9e2fd62f8389') +
        allGenres(db)
            .map((g) => '<option>' + esc(g) + '</option>')
            .join('');
    $('genreFilter').value = currentGenre;
    const q = $('search').value,
        field = $('searchField').value,
        genre = $('genreFilter').value,
        tag = $('tagFilter').value;
    const tags = knownTags(db.songs);
    $('tagFilter').innerHTML =
        uiText('app.05530f9d6591') +
        tags
            .map(
                (t) =>
                    '<option value="' +
                    esc(t.name) +
                    '">' +
                    esc(t.name) +
                    ' (' +
                    t.count +
                    ')</option>',
            )
            .join('');
    if (tag && !tags.some((t) => t.name === tag)) $('tagFilter').add(new Option(tag + ' (0)', tag));
    $('tagFilter').value = tag;
    $('artistProfile').hidden = !selectedArtist;
    if (selectedArtist) {
        const all = songsForArtist(db.songs, selectedArtist),
            artist = people(db.songs).find((p) => p.key === selectedArtist),
            songs = all.filter((s) => catalogMatches(s, genre, tag) && matches(s, q, 'all'));
        $('artistName').textContent = artist?.name || uiText('app.6814c0516de3');
        $('artistReading').textContent = artist?.reading || '';
        $('artistStats').textContent =
            all.length + uiText('app.cad10898edd0') + songs.length + uiText('app.6932f86638f8');
        $('artistGenres').innerHTML = [...new Set(all.map(genreOf))]
            .map((g) => '<button data-filter-genre="' + esc(g) + '">' + esc(g) + '</button>')
            .join('');
        $('count').textContent = songs.length + ' / ' + all.length + uiText('app.1802ef74ff67');
        $('library').innerHTML = songCards(songs);
    } else if (field === 'artist') {
        const filtered = db.songs.filter((s) => catalogMatches(s, genre, tag)),
            artists = people(filtered).filter((p) => personMatches(p, q));
        $('count').textContent = artists.length + uiText('app.44bb54f1e2e1');
        $('library').innerHTML =
            artists
                .map(
                    (p) =>
                        '<button class="song song-card artist-card" data-artist="' +
                        esc(p.key) +
                        uiText('app.5111cd39ca58') +
                        esc(p.name) +
                        '</b><small>' +
                        esc(p.reading) +
                        '</small><span>' +
                        p.count +
                        uiText('app.a6d34cafbfdb'),
                )
                .join('') || uiText('app.a0486bca2ad1');
    } else {
        const songs = db.songs.filter((s) => catalogMatches(s, genre, tag) && matches(s, q, field));
        $('count').textContent =
            songs.length + ' / ' + db.songs.length + uiText('app.1802ef74ff67');
        $('library').innerHTML = songCards(songs);
    }
    const songIds = new Set(db.songs.map((song) => song.id));
    $('history').innerHTML =
        db.history
            .map(
                (h, i) =>
                    '<div class="history-row"><div>' +
                    (songIds.has(h.songId)
                        ? '<button class="history-title" data-history-song="' + esc(h.songId) + '">'
                        : '<b>') +
                    esc(h.song) +
                    (songIds.has(h.songId) ? '</button>' : '</b>') +
                    '<small>' +
                    esc(h.artist || '') +
                    ' · ' +
                    new Date(h.date).toLocaleString(document.documentElement.lang) +
                    '</small></div><button data-result="' +
                    i +
                    '">' +
                    (h.results?.length || h.result
                        ? uiText('app.c7fae0b56a6c')
                        : uiText('app.64d93985350f')) +
                    '</button>' +
                    (songIds.has(h.songId)
                        ? '<button data-queue="' + esc(h.songId) + uiText('app.93570a48c460')
                        : '') +
                    '</div>',
            )
            .join('') || uiText('app.52f30b782ace');
    updateState();
    updateSearchUI(q, field, genre, tag);
    renderSongPage();
}
function navSelection() {
    $('scoringToggle').classList.toggle('selected', view === 'scoring');
    const songs = document.querySelector('#roomBar [data-view="home"]');
    songs.classList.toggle('selected', ['home', 'search', 'discovery', 'history', 'song'].includes(view));
    for (const item of document.querySelectorAll('#roomBar button, #usersButton'))
        item.setAttribute('aria-current', item.classList.contains('selected') ? 'page' : 'false');
    for (const b of document.querySelectorAll('[data-discovery]'))
        b.classList.toggle(
            'selected',
            view === 'discovery' && b.dataset.discovery === $('discoveryPage').dataset.kind,
        );
}
let songReturn = null;
function listPosition() {
    const list = $(keyboardOpen ? 'recommendationList' : 'library');
    return { top: list.scrollTop, index: [...list.children].indexOf(document.activeElement) };
}
function restoreList(position) {
    if (!position) return;
    const list = $(keyboardOpen ? 'recommendationList' : 'library');
    list.scrollTop = position.top;
    list.children[position.index]?.focus({ preventScroll: true });
}
let returnToRow;
function openListedSong(row, songId, back) {
    const list = back === 'history' ? $('historyPanel') : row.parentElement;
    returnToRow = { view: back, row, list, top: list.scrollTop };
    openSongPage(songId, back);
}
function setView(v) {
    if (v !== 'song' && returnToRow) {
        const saved = returnToRow;
        returnToRow = null;
        if (view === 'song' && v === saved.view)
            requestAnimationFrame(() => {
                if (view !== v || !saved.row.isConnected) return;
                saved.list.scrollTop = saved.top;
                saved.row.focus({ preventScroll: true });
            });
    }
    const returning = view === 'song' && v === 'search' && songReturn;
    if (view === 'search' && v === 'song') songReturn = listPosition();
    else if (v !== 'song') songReturn = null;
    view = v;
    $('scoringDialog').hidden = v !== 'scoring';
    const isHistory = v === 'history',
        discovery = v === 'discovery';
    $('usersPage').hidden = v !== 'users';
    $('userDetailPage').hidden = v !== 'userDetail';
    $('historyPanel').hidden = !isHistory;
    $('selectionDesk').hidden = v !== 'home';
    $('discoveryPage').hidden = !discovery;
    $('browsePanel').hidden = touch
        ? !['search', 'queue', 'song', 'discovery', 'users', 'userDetail', 'scoring'].includes(v)
        : isHistory || v === 'home';
    $('searchPanel').hidden = v !== 'search';
    $('songPage').hidden = v !== 'song';
    $('queuePanel').hidden =
        ['users', 'userDetail', 'scoring'].includes(v) ||
        discovery ||
        v === 'home' ||
        v === 'song' ||
        (touch && v !== 'queue');
    $('playerPanel').hidden = touch
        ? v !== 'remote'
        : isHistory || v === 'home' || discovery || v === 'scoring';
    document.body.dataset.view = v;
    document.body.classList.toggle('keyboard-open', keyboardOpen && v === 'search');
    for (const b of document.querySelectorAll('[data-view]'))
        b.classList.toggle('selected', b.dataset.view === v);
    if (v === 'search') render();
    if (v === 'remote' && touch) remoteMix();
    if (returning) restoreList(returning);
    $('usersButton').classList.toggle('selected', ['users', 'userDetail'].includes(v));
    navSelection();
    window.dispatchEvent(new Event('viewchange'));
}

configureUsers(setView);
configureScoringPage(setView);
configureSongPage({ view: setView, artist: openArtist, dispatch });
setupDiscovery(openSongPage, setView);
$('queueCancelConfirm').onclick = () => {
    if (cancelReservation) dispatch('remove', cancelReservation);
    cancelReservation = null;
    $('queueCancelDialog').close();
};
function applySettings() {
    const s = db.settings;
    if (player) player.refreshSettings().catch((e) => toast(e.message));
    document.body.classList.toggle('dual-mode', !touch);
    $('openTouch').hidden = touch;
    $('scoringToggle').textContent = uiText('scoring.title');
    $('scoringToggle').classList.toggle('enabled', s.scoring !== false);
    const font = (s.lyricFont || 'Yu Gothic').replace(/["\\;]/g, '');
    document.documentElement.style.setProperty('--lyric-font', '"' + font + '",sans-serif');
    document.documentElement.style.setProperty('--lyric-color', s.lyricColor || '#ff0000');
    document.documentElement.style.setProperty('--lyric-size', (s.lyricSize || 3.5) + 'cqw');
}
document.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.view) setView(b.dataset.view);
    if (b.dataset.remoteTab) {
        document.querySelector('.console-body').dataset.tab = b.dataset.remoteTab;
        for (const tab of document.querySelectorAll('[data-remote-tab]'))
            tab.setAttribute('aria-pressed', String(tab === b));
    }
    if (b.hasAttribute('data-clear-search')) {
        $('search').value = $('genreFilter').value = $('tagFilter').value = '';
        render();
        if (keyboardOpen) $('search').focus();
        else $('searchBack').focus();
    }
    if (b.dataset.search) {
        leaveArtist(false);
        $('searchField').value = b.dataset.search;
        $('search').value = '';
        keyboardOpen = true;
        render();
        setView('search');
    }
    if (b.dataset.artist) openArtist(b.dataset.artist);
    if (b.dataset.filterGenre) {
        $('genreFilter').value = b.dataset.filterGenre;
        render();
    }
    if (b.dataset.filterTag) {
        $('tagFilter').value = b.dataset.filterTag;
        render();
    }
    if (b.dataset.remoteGuideLevel !== undefined)
        sendCommand('guideLevel', Number(b.dataset.remoteGuideLevel));
    if (b.dataset.playbackEnvironment)
        sendCommand('playbackEnvironment', b.dataset.playbackEnvironment);
    if (b.dataset.command) dispatch(b.dataset.command);
    if (b.dataset.queue) dispatch('queue', b.dataset.queue);
    if (b.dataset.play) dispatch('play', b.dataset.play);
    if (b.dataset.remove) {
        cancelReservation = b.dataset.remove;
        const entry = state.queue.find((x) => x.id === cancelReservation);
        $('queueCancelTitle').textContent =
            db.songs.find((s) => s.id === entry?.songId)?.title || uiText('app.4b70e2028ff0');
        $('queueCancelDialog').showModal();
    }
    if (b.dataset.move)
        dispatch('moveQueue', { id: b.dataset.move, delta: Number(b.dataset.delta) });
    if (b.dataset.song) openSongPage(b.dataset.song);
    if (b.dataset.historySong) openListedSong(b, b.dataset.historySong, 'history');
    if (b.dataset.profileSong) {
        $('usersDialog').close();
        openListedSong(b, b.dataset.profileSong, 'userDetail');
    }
    if (b.dataset.result !== undefined) {
        const h = db.history[Number(b.dataset.result)],
            rs = h.results || (h.result ? [{ mic: 1, result: h.result }] : []);
        $('result').hidden = false;
        $('result').innerHTML =
            '<h2>' +
            esc(h.song) +
            '</h2>' +
            (db.settings.resultGrouping === 'combined'
                ? [{ mic: uiText('app.08b602275aee'), result: combineResults(rs) }]
                : rs
            )
                .map(
                    (r) =>
                        '<h3>' +
                        (r.mic === '全体' ? uiText('app.08b602275aee') : 'MIC ' + r.mic) +
                        '</h3>' +
                        resultHTML(r.result, db.songs.find((s) => s.id === h.songId)?.notes || []),
                )
                .join('');
        $('result').innerHTML += aiResultHTML(h.aiResults);
        if (!rs.length) $('result').innerHTML += uiText('app.27764f853848');
        setView('history');
        animateResults($('result'));
        $('result').scrollIntoView({ behavior: 'smooth' });
    }
    if (b.dataset.close) {
        $(b.dataset.close).close();
    }
});
$('add').onclick = () => openEditor();
$('search').oninput = () => {
    keyboardOpen = true;
    render();
};
$('search').onfocus = () => {
    keyboardOpen = true;
    render();
};
$('songSort').onchange = render;
$('search').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        submitSearch();
    }
});
$('searchField').onchange = () => {
    leaveArtist(false);
    render();
};
$('seek').onchange = () => dispatch('seek', Number($('seek').value));
$('openTouch').onclick = () => window.open('/?touch=1', 'singroom-touch', 'width=1100,height=800');
async function fullscreen() {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
}
$('full').onclick = () => {
    document.body.classList.add('cinema-mode');
    $('exitCinema').hidden = false;
};
$('exitCinema').onclick = () => {
    document.body.classList.remove('cinema-mode');
    $('exitCinema').hidden = true;
};
$('scoringToggle').onclick = async () => {
    openScoringPage();
};
$('filterButton').onclick = () => $('filterDialog').showModal();
$('searchBack').onclick = () => {
    if (selectedArtist) return $('artistBack').click();
    keyboardOpen = true;
    render();
};
// OSキーボードがレイアウト領域を変えずに画面を覆う端末にも対応する。
function fitPhoneSearch() {
    if (!touch) return;
    const viewport = window.visualViewport;
    const height = viewport && viewport.scale === 1 ? Math.floor(viewport.height) : innerHeight;
    const compact = innerWidth <= 650 && (height < 540 || innerHeight - height > 120);
    document.body.classList.toggle('compact-search', compact);
    if (compact) document.body.style.setProperty('--search-height', height + 'px');
    else document.body.style.removeProperty('--search-height');
}
window.visualViewport?.addEventListener('resize', fitPhoneSearch);
window.addEventListener('resize', fitPhoneSearch);
fitPhoneSearch();

function keyboard() {
    $('letterBoard').innerHTML =
        '<div class="key-matrix">' +
        keyboardCells(kana)
            .map((c) =>
                !c.label
                    ? ''
                    : '<button type="button" style="grid-row:' +
                      c.row + (c.height ? ' / span ' + c.height : '') +
                      ';grid-column:' +
                      c.col +
                      ' / span ' +
                      (c.span || 1) +
                      '" ' +
                      (c.action
                          ? 'data-kbd="' + c.action + '"'
                          : 'data-char="' + esc(c.char) + '"') +
                      (c.action === 'search'
                          ? ' class="primary keyboard-search"'
                          : /[ぁぃぅぇぉっゃゅょ゛゜ー]/.test(c.label)
                            ? ' class="keyboard-modifier"'
                            : '') +
                      '>' +
                      esc(c.span ? uiText('keypad.' + (c.action === 'mode' && !kana ? 'kana' : c.action)) : c.label) +
                      '</button>',
            )
            .join('') +
        '</div>';
}

keyboard();
$('letterBoard').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    let v = $('search').value;
    const k = b.dataset.kbd;
    if (k === 'search') {
        submitSearch();
        return;
    }
    if (b.dataset.char !== undefined) v += b.dataset.char;
    if (k === 'back') v = [...v].slice(0, -1).join('');
    if (k === 'clear') v = '';
    if (k === 'mode') {
        kana = !kana;
        keyboard();
    }
    if (['voiced', 'semi'].includes(k)) v = modifyKana(v, k);
    if (k === 'small' && v) {
        const large = uiText('app.4c6756af3de9'),
            small = uiText('app.a056f3fca2f4'),
            last = v.at(-1),
            i = large.indexOf(last),
            j = small.indexOf(last);
        if (i >= 0) v = v.slice(0, -1) + small[i];
        else if (j >= 0) v = v.slice(0, -1) + large[j];
    }
    $('search').value = v;
    keyboardOpen = true;
    render();
};
let deviceRequest = 0;
let deviceValues = null;
const deviceFields = ['mic','mic1','mic2','mic3','output'];
const readDevices = () => deviceFields.map(id => $(id).value);
const hostAudio = ['localhost','127.0.0.1','[::1]'].includes(location.hostname) &&
    Boolean(navigator.mediaDevices?.enumerateDevices);
if (!hostAudio) {
    for (const id of [...deviceFields,'micAccess','micTestStart','micLatencyTestStart','leakTestStart']) {
        $(id).disabled = true;
        $(id).title = uiText('room.localAudio');
    }
    for (const id of ['mic','micTestStart','leakTestStart']) {
        const message = document.createElement('p');
        message.textContent = uiText('room.localAudio');
        $(id).closest('.settings-section').prepend(message);
    }
}

async function devices(keepSelection = false) {
    if (!hostAudio) return;
    if (!keepSelection) deviceValues = null;
    const request = ++deviceRequest;
    const list = await navigator.mediaDevices.enumerateDevices();
    if (request !== deviceRequest || !$('settingsDialog').open) return;
    const output = keepSelection ? $('output').value : db.settings.output || '';
    const values = keepSelection && $('mic').options.length
        ? ['mic', 'mic1', 'mic2', 'mic3'].map((id) => $(id).value)
        : db.settings.mics || [db.settings.mic || '', 'off', 'off', 'off'];
    for (const [i, id] of ['mic', 'mic1', 'mic2', 'mic3'].entries()) {
        const select = $(id);
        if (!select) continue;
        select.innerHTML =
            uiText('app.02ff1408b01a') +
            list
                .filter((d) => d.kind === 'audioinput' && d.deviceId)
                .map(
                    (d) =>
                        '<option value="' +
                        esc(d.deviceId) +
                        '">' +
                        esc(d.label || uiText('app.cc78bf47f340')) +
                        '</option>',
                )
                .join('');
        const wanted = values[i] ?? 'off';
        if (![...select.options].some((o) => o.value === wanted)) {
            const o = new Option(uiText('app.49375570c1a7'), wanted);
            select.add(o);
        }
        select.value = wanted;
    }
    $('output').innerHTML =
        uiText('app.8a4b9d39e4e1') +
        list
            .filter((d) => d.kind === 'audiooutput' && d.deviceId)
            .map(
                (d) =>
                    '<option value="' +
                    esc(d.deviceId) +
                    '">' +
                    esc(d.label || uiText('app.83d4a06ddba4')) +
                    '</option>',
            )
            .join('');
    if (output && ![...$('output').options].some((o) => o.value === output))
        $('output').add(new Option(uiText('app.49375570c1a7'), output));
    $('output').value = output;
    deviceValues ??= readDevices();
    $('leakMicIndex').dispatchEvent(new Event('devicesloaded'));
}
let studioBase, studioInitial;
$('settings').onclick = () => {
    studioBase = structuredClone(db.settings);
    deviceValues = null;
    openBgmSettings();
    $('resultGrouping').value = db.settings.resultGrouping || 'separate';
    $('otherGenreLast').checked = db.settings.otherGenreLast !== false;
    window.dispatchEvent(new Event('genresrefresh'));
    for (const kind of ['standby', 'result']) {
        $(kind + 'BgmFile').value = '';
        $('clear' + kind[0].toUpperCase() + kind.slice(1) + 'Bgm').checked = false;
    }
    for (const [k, def] of Object.entries({
        latency: 0,
        gate: 0.015,
        volume: 0.8,
        lyricSize: 3.5,
        resultSeconds: 30,
        bgmVolume: 0.25,
    }))
        $(k).value = db.settings[k] ?? def;
    $('scoring').checked = db.settings.scoring !== false;
    $('autoMicLatency').checked = db.settings.autoMicLatency === true;
    $('experimentalCenteredPitch').checked = db.settings.experimentalCenteredPitch === true;
    $('accompanimentLeakEnabled').checked = db.settings.accompanimentLeakEnabled === true;
    $('noiseSuppression').checked = db.settings.noiseSuppression === true;
    $('displayLanguage').value = db.settings.language || 'ja';
    $('echoCancellation').checked = db.settings.echoCancellation === true;
    $('octaveScoring').checked = db.settings.octaveScoring !== false;
    const policy = scoringPolicy(db.settings.scoringPolicy);
    for (const key of Object.keys(policy))
        $('score' + key[0].toUpperCase() + key.slice(1)).value = policy[key];
    $('echoEnabled').checked = db.settings.echoEnabled === true;
    for (const k of ['echoLevel', 'echoDelay']) $(k).value = db.settings[k] ?? 0.18;
    for (let i = 0; i < 4; i++)
        $('micLatency' + i).value = db.settings.micLatency?.[i] ?? db.settings.latency ?? 0;
    const font = db.settings.lyricFont || 'Yu Gothic';
    $('lyricFont').value = [...$('lyricFont').options].some((o) => o.value === font)
        ? font
        : 'custom';
    $('customFont').value = font;
    $('lyricColorCode').value = db.settings.lyricColor || '#ff0000';
    colorPreview();
    fontPreview();
    refreshAssets().catch((e) => toast(e.message));
    studioInitial = { ...readStudio(), ...bgmValues() };
    $('settingsDialog').showModal();
    devices().catch((e) => toast(e.message));
};
function fontPreview() {
    const font = $('lyricFont').value === 'custom' ? $('customFont').value : $('lyricFont').value;
    document.querySelector('.subtitle-preview').style.fontFamily =
        '"' + font.replace(/["\\;]/g, '') + '",sans-serif';
    document.querySelector('.subtitle-preview').style.fontSize =
        Number($('lyricSize').value) * 7 + 'px';
}
$('lyricFont').onchange = fontPreview;
$('customFont').oninput = fontPreview;
$('lyricSize').oninput = fontPreview;
function colorPreview() {
    const c = $('lyricColorCode').value;
    if (CSS.supports('color', c)) $('sungPreview').style.color = c;
    if (/^#[0-9a-f]{6}$/i.test(c)) $('lyricColor').value = c;
}
$('lyricColor').oninput = () => {
    $('lyricColorCode').value = $('lyricColor').value;
    colorPreview();
};
$('lyricColorCode').oninput = colorPreview;
$('micAccess').onclick = async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    try {
        await devices(true);
    } finally {
        stream.getTracks().forEach((t) => t.stop());
    }
};
function readStudio() {
    let policy;
    try {
        policy = scoringPolicy(
            Object.fromEntries(
                ['perfect', 'great', 'good', 'ok', 'referenceConfidence'].map((key) => [
                    key,
                    Number($('score' + key[0].toUpperCase() + key.slice(1)).value),
                ]),
            ),
        );
    } catch {
        toast(uiText('precision.invalidPolicy'));
        return;
    }
    const color = $('lyricColorCode').value.trim();
    if (!CSS.supports('color', color)) return toast(uiText('app.fdc916ae0cdb'), false);
    const currentDevices = readDevices();
    const mics = currentDevices.slice(0,4),
        enabled = mics.filter((id) => id !== 'off');
    if (deviceValues && new Set(enabled).size !== enabled.length) return toast(uiText('app.69d2c325e7df'));
    const settings = {
        scoringPolicy: policy,
        language: $('displayLanguage').value,
        autoMicLatency: $('autoMicLatency').checked,
        experimentalCenteredPitch: $('experimentalCenteredPitch').checked,
        accompanimentLeakEnabled: $('accompanimentLeakEnabled').checked,
        octaveScoring: $('octaveScoring').checked,
        echoEnabled: $('echoEnabled').checked,
        echoLevel: Math.max(0, Math.min(0.5, Number($('echoLevel').value))),
        echoDelay: Math.max(0.08, Math.min(0.5, Number($('echoDelay').value))),
        otherGenreLast: $('otherGenreLast').checked,
        noiseSuppression: $('noiseSuppression').checked,
        echoCancellation: $('echoCancellation').checked,
        micLatency: [0, 1, 2, 3].map((i) =>
            Math.max(-500, Math.min(2000, Number($('micLatency' + i).value) || 0)),
        ),
        ...(deviceValues && mics.some((value,i) => value !== deviceValues[i]) ? {mics} : {}),
        ...(deviceValues && currentDevices[4] !== deviceValues[4] ? {output:currentDevices[4]} : {}),
        scoring: $('scoring').checked,
        lyricColor: color,
        lyricFont:
            $('lyricFont').value === 'custom'
                ? $('customFont').value || 'sans-serif'
                : $('lyricFont').value,
    };
    for (const [k, min, max] of [
        ['latency', -1000, 2000],
        ['gate', 0.001, 0.3],
        ['volume', 0, 1],
        ['lyricSize', 2, 8],
        ['resultSeconds', 1, 300],
        ['bgmVolume', 0, 1],
    ])
        settings[k] = Math.max(min, Math.min(max, Number($(k).value) || min));
    return { ...settings, ...assetSettings(), resultGrouping: $('resultGrouping').value };
}

function conflictLabel(key) {
    const labels = {
        scoringPolicy: 'studio.policy', micLatency: 'studio.latency', mics: 'studio.inputs',
        standbyBgms: 'studio.standby', resultBgm: 'studio.result', standbyVideos: 'studio.videos',
    };
    if (labels[key]) return uiText(labels[key]);
    const id = { language: 'displayLanguage', lyricColor: 'lyricColorCode' }[key] || key;
    const label = $(id)?.closest('label');
    return [...(label?.childNodes || [])].filter(node => node.nodeType === 3)
        .map(node => node.textContent.trim()).join(' ').trim() || key;
}

function chooseSettings(keys) {
    const dialog = document.createElement('dialog');
    dialog.className = 'studio-conflict';
    dialog.setAttribute('aria-labelledby', 'studioConflictTitle');
    const title = document.createElement('h2');
    title.id = 'studioConflictTitle';
    title.textContent = uiText('studio.conflict');
    const fields = document.createElement('p');
    fields.textContent = keys.map(conflictLabel).join(' / ');
    const help = document.createElement('p');
    help.textContent = uiText('studio.resolve');
    dialog.append(title, fields, help);
    for (const choice of ['cancel', 'remote', 'mine']) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.choice = choice;
        button.textContent = uiText('studio.' + choice);
        button.onclick = () => dialog.close(choice);
        dialog.append(button);
    }
    document.body.append(dialog);
    return new Promise(resolve => {
        dialog.onclose = () => {
            dialog.remove();
            resolve(dialog.returnValue);
        };
        dialog.showModal();
    });
}

$('saveSettings').onclick = async () => {
    const values = readStudio();
    if (!values) return;
    const dialog = $('settingsDialog');
    const saveButton = $('saveSettings');
    if (dialog.inert) return;
    const label = saveButton.textContent;
    saveButton.textContent = uiText('studio.saving');
    dialog.inert = true;
    const preventClose = event => event.preventDefault();
    dialog.addEventListener('cancel', preventClose, true);
    try {
        let settings = changedSettings(studioInitial, { ...values, ...await saveBgmSettings() });
        const latest = (await api('/api/library?fields=settings')).settings;
        const conflicts = conflictingSettings(studioBase, latest, settings);
        if (conflicts.length) {
            const choice = await chooseSettings(conflicts);
            if (choice === 'remote') settings = keepRemote(settings, conflicts);
            else if (choice !== 'mine') return;
        }
        const expectedSettings = Object.fromEntries(Object.keys(settings).map(k => [k, latest[k]]));
        if (Object.keys(settings).length) await change('settings', { settings, expectedSettings });
        else await reload();
        dialog.close();
        toast(uiText('app.e13eb5d07855'));
    } catch (error) {
        toast(error.message, false);
    } finally {
        dialog.inert = false;
        saveButton.textContent = label;
        dialog.removeEventListener('cancel', preventClose, true);
        if (dialog.open) saveButton.focus();
    }
};
$('clearHistory').onclick = async () => {
    if (confirm(uiText('app.5e090f2cb317'))) {
        await change('clearHistory');
        $('result').hidden = true;
        toast(uiText('app.05e5a656ba04'));
    }
};
window.addEventListener('librarychange', () => {
    render();
    applySettings();
});
async function migrateReadings() {
    if (touch || readingMigration) return;
    readingMigration = true;
    for (const song of [...db.songs]) {
        try {
            const needsReading = !song.titleReading || (!song.artistReading && song.artist),
                cues = song.cues || parseCaptions(song.lyricText),
                needsRuby = cues.some((c) => !c.ruby && !c.readingManual);
            if (!needsReading && !needsRuby) continue;
            let updates = {};
            if (needsReading) {
                const r = await api(
                    '/api/readings?title=' +
                        encodeURIComponent(song.title) +
                        '&artist=' +
                        encodeURIComponent(song.artist || ''),
                );
                updates = {
                    titleReading: song.titleReading || r.titleReading,
                    artistReading: song.artistReading || r.artistReading,
                };
            }
            if (needsRuby) {
                const annotations = await api('/api/ruby', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ texts: cues.map((c) => c.rubySource || c.text) }),
                });
                updates.cues = cues.map((c, i) =>
                    c.ruby || c.readingManual
                        ? c
                        : { ...c, ...annotations[i], rubySource: c.rubySource || c.text },
                );
            }
            const latest = db.songs.find((s) => s.id === song.id);
            if (latest) await change('song', { song: { ...latest, ...updates } });
        } catch (e) {
            toast(uiText('app.fbf3401c70f1') + e.message);
            break;
        }
    }
}
$('genreFilter').innerHTML =
    uiText('app.9e2fd62f8389') + GENRES.map((g) => '<option>' + g + '</option>').join('');
$('genreFilter').onchange = render;
$('tagFilter').onchange = render;
$('clearFilters').onclick = () => {
    $('genreFilter').value = '';
    $('tagFilter').value = '';
    render();
};
function openArtist(key) {
    songReturn = null;
    if (!selectedArtist)
        previousSearch = {
            query: $('search').value,
            field: $('searchField').value,
            keyboardOpen,
            genre: $('genreFilter').value,
            tag: $('tagFilter').value,
            position: listPosition(),
        };
    selectedArtist = key;
    $('search').value = '';
    $('search').placeholder = uiText('app.64d8dc1c6028');
    keyboardOpen = false;
    setView('search');
    $('library').scrollTop = 0;
}
function leaveArtist(restore = true) {
    selectedArtist = '';
    if (restore && previousSearch) {
        $('search').value = previousSearch.query;
        $('searchField').value = previousSearch.field;
        $('genreFilter').value = previousSearch.genre;
        $('tagFilter').value = previousSearch.tag;
    }
    previousSearch = null;
    $('search').placeholder = uiText('app.2dc82f327f0b');
}
$('artistBack').onclick = () => {
    const previous = previousSearch;
    leaveArtist();
    keyboardOpen = previous?.keyboardOpen ?? false;
    render();
    restoreList(previous?.position);
};
function submitSearch() {
    keyboardOpen = false;
    $('search').blur();
    render();
    $('library').scrollTop = 0;
}
function updateSearchUI(q, field, genre, tag) {
    const empty = $('library').querySelector('.empty');
    if (empty && (q.trim() || genre || tag)) {
        const reset = document.createElement('button');
        reset.dataset.clearSearch = '';
        reset.textContent = uiText('touch.reset');
        empty.append(reset);
    }
    $('searchHeading').textContent =
        field === 'artist' ? uiText('app.4a19dec3ed4a') : uiText('app.2fc4c4481ba8');
    navSelection();
    const p = searchPresentation(keyboardOpen, q);
    $('searchInputRow').hidden = !keyboardOpen;
    $('searchBack').hidden = keyboardOpen || Boolean(selectedArtist);
    $('sortLabel').hidden = keyboardOpen;
    $('artistBack').hidden = !selectedArtist;
    $('letterBoard').hidden = !keyboardOpen;
    $('library').hidden = !p.showLibrary;
    $('candidatePanel').hidden = !p.showSide;
    $('finderBody').hidden = !keyboardOpen;
    $('suggestionHeading').textContent = uiText('html.b3cd0ed8a602');
    document.body.classList.toggle('keyboard-open', keyboardOpen && view === 'search');
    $('searchPanel').classList.remove('show-recommendations');
    document.body.classList.remove('recommendations-visible');
    $('refreshRecommendations').hidden = Boolean(q.trim());
    $('suggestionHint').textContent = q.trim()
        ? uiText('app.9c1a526e3996')
        : uiText('app.a31fd26a984e');
    if (keyboardOpen) {
        if (q.trim() || selectedArtist || genre || tag) {
            $('suggestionHeading').textContent = uiText('app.5b324b5831f4');
            $('recommendationList').innerHTML = $('library').innerHTML;
        } else {
            const ids = new Set(db.songs.map((s) => s.id));
            recommendationIds = recommendationIds.filter((id) => ids.has(id));
            if (recommendationIds.length !== Math.min(4, ids.size))
                recommendationIds = randomRecommendations(db.songs).map((s) => s.id);
            $('recommendationList').innerHTML = songCards(
                recommendationIds.map((id) => db.songs.find((s) => s.id === id)).filter(Boolean),
            );
        }
    }
}
$('runSearch').onclick = submitSearch;
$('refreshRecommendations').onclick = () => {
    recommendationIds = randomRecommendations(db.songs).map((s) => s.id);
    render();
};
render();
applySettings();
setView(view);
migrateReadings();
startIntroduction().catch((e) => toast(e.message));

$('addGenre').onclick = async () => {
    await change('addGenre', { name: $('newGenre').value });
    $('newGenre').value = '';
    toast(uiText('app.c4b1afc1ae4b'));
};

$('roomButton').hidden = touch;

function renderRemoteLyrics() {
    const song = db.songs.find((s) => s.id === state.songId);
    const root = $('remoteLyricsText');
    root.dataset.song = state.songId || '';
    $('remoteLyricsTitle').textContent = song?.title || uiText('app.d58c01441f68');
    root.innerHTML = song
        ? effectiveCues(song)
              .filter((c) => c.kind !== 'line-reset')
              .map(
                  (c) =>
                      '<p class="' +
                      (c.chorus ? 'remote-chorus' : '') +
                      '" data-start="' +
                      c.start +
                      '" data-end="' +
                      c.end +
                      '">' +
                      (c.kind === 'interlude'
                          ? uiText('app.6ddc515ce3d9')
                          : rubyHTML(c, song.furigana !== false)) +
                      '</p>',
              )
              .join('') || uiText('app.807af86b4612')
        : uiText('app.af6442496474');
}
$('remoteLyricsButton').onclick = () => {
    if (!state.songId) return toast(uiText('app.d58c01441f68'));
    renderRemoteLyrics();
    $('remoteLyricsDialog').showModal();
};
setInterval(() => {
    if (!$('remoteLyricsDialog').open) return;
    if ($('remoteLyricsText').dataset.song !== (state.songId || '')) renderRemoteLyrics();
    for (const p of $('remoteLyricsText').querySelectorAll('[data-start]'))
        p.classList.toggle(
            'current',
            state.time >= Number(p.dataset.start) && state.time < Number(p.dataset.end),
        );
}, 500);

const pendingMix = new Map();
function requestMix(kind, value) {
    pendingMix.set(kind, { value, until: Date.now() + 4000 });
    sendCommand('mix', { kind, value });
}
function remoteMix() {
    const environment = playbackEnvironment(
        state.playbackEnvironment ?? db.settings.playbackEnvironment,
    );
    for (const button of document.querySelectorAll('[data-playback-environment]'))
        button.setAttribute(
            'aria-pressed',
            String(button.dataset.playbackEnvironment === environment),
        );
    const leak = $('remoteLeakStatus');
    const leakStatus =
        environment === 'headphones' || db.settings.accompanimentLeakEnabled !== true
            ? 'off'
            : state.accompanimentLeakActive
              ? 'on'
              : state.phase === 'playing'
                ? 'bypassed'
                : 'pending';
    if (leak.dataset.state !== leakStatus) {
        leak.dataset.state = leakStatus;
        leak.textContent = uiText(`leak.remote.${leakStatus}`);
    }
    const available =
        state.guideAvailability ||
        guideAvailability(
            db.songs.find((s) => s.id === state.songId),
            state.phase,
        );
    for (const kind of ['guide', 'melody']) {
        const enabled = available[kind === 'guide' ? 'vocal' : 'melody'];
        const input = $('remote' + kind[0].toUpperCase() + kind.slice(1));
        input.disabled = !enabled;
        input.closest('.mix-line').title = enabled
            ? ''
            : kind === 'guide'
              ? uiText('app.ac19b73248a0')
              : uiText('app.8f328c1d6ae6');
        for (const b of document.querySelectorAll('[data-mix-step="' + kind + '"]'))
            b.disabled = !enabled;
    }
    for (const b of document.querySelectorAll('[data-remote-guide-level]'))
        b.disabled = !available.vocal;
    $('remoteGuideEnabled').disabled = !available.vocal;
    const mix = state.mix || {
        tempo: 1,
        audio: db.settings.volume ?? 0.8,
        guide: db.settings.guideVolume ?? 0.18,
        melody: db.settings.melodyVolume ?? 0.18,
        mic: db.settings.micVolume ?? (db.settings.echoEnabled ? 0.18 : 0),
        echo: db.settings.echoEnabled ? (db.settings.echoLevel ?? 0.18) : 0,
    };
    for (const kind of ['Tempo', 'Guide', 'Melody', 'Mic', 'Audio', 'Echo']) {
        const id = kind.toLowerCase(),
            pending = pendingMix.get(id);
        if (
            pending &&
            (Math.abs((mix[id] ?? 0) - pending.value) < 0.001 || Date.now() > pending.until)
        )
            pendingMix.delete(id);
        const v = Math.round((pendingMix.get(id)?.value ?? mix[id] ?? 0) * 100);
        if (document.activeElement !== $('remote' + kind)) $('remote' + kind).value = v;
        $('remote' + kind + 'Value').textContent = v + (kind === 'Tempo' ? '%' : '');
    }
    for (const b of document.querySelectorAll('[data-remote-guide-level]'))
        b.setAttribute(
            'aria-pressed',
            String(Number(b.dataset.remoteGuideLevel) === (state.guideEnabled ? mix.guide : 0)),
        );
    for (const [id, key] of [
        ['remoteLyricOffset', 'lyric'],
        ['remoteVideoOffset', 'video'],
        ['remoteScoreOffset', 'score'],
    ])
        $(id).textContent = (state.offsets?.[key] ?? 0).toFixed(1) + uiText('app.9dcdc2b289b9');
    if (document.activeElement !== $('remoteGuideEnabled'))
        $('remoteGuideEnabled').checked = Boolean(state.guideEnabled);
}
for (const kind of ['Tempo', 'Guide', 'Melody', 'Mic', 'Audio', 'Echo'])
    $('remote' + kind).onchange = () =>
        requestMix(kind.toLowerCase(), Number($('remote' + kind).value) / 100);
$('remoteGuideEnabled').onchange = () => sendCommand('guide', $('remoteGuideEnabled').checked);
setInterval(remoteMix, 500);
function updateDate() {
    $('touchDate').textContent = dateLabel();
}
updateDate();
setInterval(updateDate, 30000);

document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-mix-step]');
    if (!b || b.disabled) return;
    const kind = b.dataset.mixStep,
        id = 'remote' + kind[0].toUpperCase() + kind.slice(1),
        input = $(id),
        current = Number(input.value),
        next = Math.max(
            Number(input.min),
            Math.min(Number(input.max), current + Number(b.dataset.delta)),
        );
    input.value = next;
    $(id + 'Value').textContent = Math.round(next) + (kind === 'tempo' ? '%' : '');
    requestMix(kind, next / 100);
});

if (!touch) {
    document.addEventListener('pointerdown', () => {
        player.ctx?.resume().catch(() => {});
        if (player.bgmGesture && ['idle', 'results'].includes(player.phase)) {
            player.bgmGesture = false;
            player.playBgm(player.phase === 'idle' ? 'standby' : 'result');
        }
    });
}

for (const [id, type] of [
    ['scoop', 'scoop'],
    ['turn', 'turn'],
    ['vibrato', 'vibrato'],
    ['fall', 'fall'],
])
    $(id).parentElement.insertAdjacentHTML('afterbegin', markSVG(type));

$('touchSettings').onclick = () => $('settings').click();

// Keep production tools on their original data/permission boundary.
if (touch) {
    const params = new URLSearchParams(location.search);
    const tool = params.get('tool');
    if (params.get('touch') === 'studio') {
        $('settingsDialog').addEventListener('close', () => location.replace('/?touch=1'), {once:true});
        $('settings').click();
    }
    if (params.get('touch') === 'classic') {
        if (tool) document.querySelector('#roomBar [data-view="home"]').addEventListener('click', () => location.assign('/?touch=1'));
        if (tool === 'edit' || tool === 'add') {
            $('addDialog').addEventListener('close',()=>location.replace('/?touch=1'),{once:true});
        }
        const ids = { add: 'add', users: 'usersButton', settings: 'touchSettings', scoring: 'scoringToggle' };
        if (Object.hasOwn(ids, tool)) $(ids[tool]).click();
        if (tool === 'remote' || tool === 'history') setView(tool);
        if (tool === 'edit') {
            const item = db.songs.find(s => s.id === params.get('song'));
            if (item) openEditor(item);
        }
        if (tool === 'song' && db.songs.some(s => s.id === params.get('song')))
            openSongPage(params.get('song'), 'home');
    }
}
