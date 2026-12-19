// SPDX-License-Identifier: GPL-3.0-only
import { mountRoomPages } from './desk-room.js';
import { takeResults, takeDetail } from './stage-view.js';
import { $, api, change, db, channel, reload, toast } from './shared.js';
import { language, t } from './i18n.js';
import { dateLabel, versionsFor } from './song-info-model.js';
import { esc, normalize, effectiveCues, vocalBounds, rubyHTML } from './model.js';
import { allGenres, genreOf, knownTags, songsForArtist, personKey } from './catalog.js';
import { keyValue } from './room-model.js';
import { scorableReference } from './scoring-policy.js';
import { displayLines } from './rolling-lyrics.js';
import { rankedSongs } from './ranking-model.js';
import { keyboardCells, modifyKana } from './search-keyboard-model.js';
import { guideAvailability } from './guide-model.js';
import { layout, searchRows, recentSongs, nextLetters } from './desk-model.js';

import { mountMediaControls } from './media-controls.js';
import { controlIcon } from './control-icons.js';

document.documentElement.lang = language;
const page = $('page');
const modal = $('confirm');
const button = (action, label, value = '', cls = '') =>
    `<button type="button" class="${cls}" data-do="${action}" data-value="${esc(value)}">${label}</button>`;
const tool = (name, label, id = '') =>
    `<a href="/?touch=editor&tool=${name}&song=${encodeURIComponent(id)}">${label}</a>`;
const iconLabel = (icon, label) => controlIcon(icon) + '<span class="control-label">' + label + '</span>';
const nav = (action, icon, label, value = '') =>
    button(action, iconLabel(icon, label), value, 'nav-control');
const send = (cmd, value) => channel.postMessage({ type: 'command', cmd, value });
const song = id => db.songs.find(s => s.id === id);
const duration = seconds => Number(seconds) > 0
    ? Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0') : '0:00';
const stack = [];
const query = new URLSearchParams(location.search);
const entryView = query.get('view');
const entrySong = song(query.get('song'));
const normalEntry = ['queue', 'remote', 'history', 'users', 'scoring'].includes(entryView);
let screen = entryView === 'song' && entrySong
    ? { name: 'song', id: entrySong.id, pitch: 0, level: 1 }
    : { name: normalEntry ? entryView : 'home', tab: null };
let room = { queue:[], phase:'idle' };
let pending = null;
let composing = false;
let queueSignature;
let sizing;
const text = (id, value) => {
    if ($(id) && $(id).textContent !== String(value)) $(id).textContent = value;
};
function remember() {
    screen.scroll = $('rows')?.scrollTop || 0;
    screen.focus = [...page.querySelectorAll('button,a')].indexOf(document.activeElement);
}
function go(next, root = false) {
    remember();
    if (root) stack.length = 0;
    else stack.push(screen);
    screen = next;
    render();
}
function back() {
    screen = stack.pop() || { name:'home',tab:null };
    render();
}
function heading(label, extra = '') {
    return `<div class="heading">${button('back',t('desk.back'))}<h1>${label}</h1>${extra}</div>`;
}
function scoreStatus(track) {
    if (!track.notes?.length) return 'missing';
    const confidence = db.settings.scoringPolicy?.referenceConfidence;
    return track.notes.some(note => note && Number.isFinite(note.midi) &&
        Number.isFinite(note.start) && Number.isFinite(note.end) && note.end > note.start &&
        scorableReference(note, confidence)) ? 'ready' : 'excluded';
}
function lyricLines(track) {
    return displayLines(effectiveCues(track)).filter(line =>
        line.kind !== 'line-reset' && line.kind !== 'interlude' && line.segments.some(cue => cue.text));
}
function rows(items, mode = '') {
    if (!items.length) return `<div class="empty">${db.songs.length ? t('desk.no.matching.songs') : t('desk.no.songs.yet')}
        ${screen.name === 'search' ? button('clear',t('desk.reset.filters')) : ''}
        ${!db.songs.length ? tool('add',t('desk.add.song')) : ''}</div>`;
    return items.map((s,i) => {
        if (mode === 'artist') return button('artist',`<strong>${esc(s.name)}</strong>
            <small>${esc(s.reading)}</small><span>${s.count} ${t('desk.trackCount')}</span>`,s.key,'record');
        const rank = mode === 'popular' ? `<em>${String(i+1).padStart(2,'0')}</em>` : '';
        return button('song',`${rank}<strong>${esc(s.title)}</strong>
            <small>${esc(s.artist || t('desk.unknown.artist'))}
                <i class="score-status">${t(scoreStatus(s) === 'ready' ? 'desk.scoreReady' : 'desk.scoreUnavailable')}</i></small>
            <span>${s.duration ? duration(s.duration) : ''}</span>`,s.id,'record');
    }).join('');
}
function home() {
    if (!db.songs.length) {
        page.innerHTML = '<section class="empty first-song"><h1>' + t('desk.no.songs.yet') +
            '</h1><a class="primary" href="/?touch=editor&tool=add">' +
            t('desk.firstSong') + '</a></section>';
        return;
    }
    if (!screen.tab) screen.tab=rankedSongs(db).length?'popular':'new';
    const tabs = [['popular',t('desk.most.sung')],['recent',t('desk.history')],['new',t('desk.new')]];
    const tab = screen.tab || 'popular';
    const list = tab === 'popular' ? rankedSongs(db).map(x=>x.song)
        : tab === 'recent' ? recentSongs(db) : searchRows(db,{query:'',order:'new'});
    page.innerHTML = `<section class="home">
        <div class="choices">
            <h1>${t('desk.find.a.song')}</h1>
            <div class="pair">
                ${button('search',iconLabel('search', t('desk.title')),'title','large')}
                ${button('search',iconLabel('artist', t('desk.artist')),'artist','large')}
            </div>
            ${button('search',t('desk.keyword.search'),'all','wide')}
            <div class="pair">
                ${button('genres',t('desk.genre'))}
                ${button('tags',t('desk.tags'))}
            </div>
            ${button('history',t('desk.full.history'))}
        </div>
        <section class="browse">
            <div class="tabs">${tabs.map(([key,label])=>button('tab',label,key,tab===key?'active':'')).join('')}</div>
            <div id="rows">${list.length ? rows(list,tab) : `<div class="empty">${t('desk.no.songs.sung.yet')}${button('tab',t('desk.browse.new.songs'),'new')}</div>`}</div>
        </section></section>`;
    page.querySelector('[data-value="title"]').id='songSearchMode';
    page.querySelector('[data-value="artist"]').id='artistSearchMode';
}
function keyboard() {
    const cells = keyboardCells(!screen.latin);
    $('keys').innerHTML = cells.filter(c=>c.label).map(c=>{
        const label = c.span ? t('keypad.'+(c.action==='mode' && screen.latin?'kana':c.action)) : esc(c.label);
        return `<button data-do="key" data-value="${esc(c.action || c.char)}"
            class="${c.action==='search'?'primary':c.span || c.row===6 || c.action?'modifier':''}"
            style="grid-area:${c.row}/${c.col}/span ${c.height||1}/span ${c.span||1}">${label}</button>`;
    }).join('');
}
function sizeFinder() {
    if (!$('finder')) return;
    const finder = $('finder');
    const mode = layout(finder.clientWidth, finder.clientHeight);
    finder.dataset.layout = mode;
    $('search').inputMode = mode === 'native' ? 'search' : 'none';
    $('keys').hidden = mode === 'native';
    $('side').hidden = mode === 'keys';
    $('runSearch').hidden = mode !== 'native';
}
function results() {
    const list = searchRows(db,screen);
    const browsing = !screen.query.trim() && !screen.genre && !screen.tag && !screen.done;
    const ranked = browsing ? rankedSongs(db).map(x=>x.song) : [];
    const subset = browsing ? (ranked.length ? ranked : searchRows(db,{query:'',order:'new'})).slice(0,4) : list;
    const title = browsing ? (ranked.length ? t('desk.most.sung') : t('desk.new')) : t('desk.results')+' '+list.length;
    text('count',title);
    text('runSearch',t('desk.search')+' '+list.length);
    $('rows').innerHTML = rows(subset,!browsing && screen.field==='artist'?'artist':'');
    if (!$('keys')) return;
    const next = nextLetters(list,screen.query,screen.field);
    for (const b of $('keys').children) {
        b.classList.toggle('likely',next.has(normalize(b.dataset.value)));
        if (b.dataset.value==='search') b.textContent = t('desk.search')+' '+list.length;
    }
}
function search() {
    const label = {title:t('desk.song.title'),artist:t('desk.artist.name'),all:t('desk.keyword.search')}[screen.field];
    const filter = button('filter',esc(screen.genre || screen.tag || t('desk.filter')));
    if (screen.done) {
        page.innerHTML = heading(esc(screen.query || screen.genre || screen.tag || label),filter) +
            `<div class="heading"><b id="count"></b>${screen.field==='artist'?'':`<select id="sort" aria-label="${t('desk.sort')}">
            <option value="kana">${t('desk.a.z')}</option><option value="popular">${t('desk.popular')}</option>
            <option value="new">${t('desk.newest')}</option></select>`}</div><div id="rows"></div>`;
        if ($('sort')) {
            $('sort').value=screen.order;
            $('sort').onchange = e=>{screen.order=e.target.value;results();};
        }
    } else {
        page.innerHTML = `<div class="entry">${button('back',t('desk.back'))}
            <input id="search" type="search" enterkeyhint="search" placeholder="${label}" aria-label="${label}" value="${esc(screen.query)}">
            ${filter}<button id="runSearch" class="primary" data-do="submit"></button></div>
            <div id="finder"><div id="keys"></div><section id="side"><h2 id="count"></h2><div id="rows"></div></section></div>`;
        keyboard();
        sizing = new ResizeObserver(sizeFinder);
        sizing.observe($('finder'));
        sizeFinder();
        const input=$('search');
        input.oncompositionstart=()=>composing=true;
        input.oncompositionend=()=>composing=false;
        input.oninput=()=>{screen.query=input.value;results();};
        input.onkeydown=e=>{
            if (e.key==='Enter' && !e.isComposing && !composing) submit();
        };
        input.focus();
        input.setSelectionRange(input.value.length,input.value.length);
    }
    results();
}
function submit() {
    if (screen.done || composing) return;
    go({...screen,done:true,scroll:0,focus:-1});
}
function key(value) {
    const input=$('search');
    if (value==='search') return submit();
    if (value==='mode') {
        screen.latin=!screen.latin;
        keyboard();
    } else if (value==='clear') input.value='';
    else {
        const a=input.selectionStart, b=input.selectionEnd;
        const before=input.value.slice(0,a);
        const changed=value==='back' ? (a===b?[...before].slice(0,-1).join(''):before) :
            ['voiced','semi'].includes(value) ? modifyKana(before,value) : before+value;
        input.value=changed+input.value.slice(b);
        input.setSelectionRange(changed.length, changed.length);
    }
    screen.query=input.value;
    results();
}
function dialog(title, body, label, apply, size = 'normal') {
    modal.dataset.size = size;
    modal.setAttribute('aria-labelledby', 'deskDialogTitle');
    modal.innerHTML = '<h2 id="deskDialogTitle">' + title + '</h2><div class="dialog-body">' + body +
        '</div><div class="actions">' + button('cancel', t('desk.back')) +
        (apply ? button('apply', label, '', 'primary') : '') + '</div>';
    pending = apply;
    modal.showModal();
}
const signed = n => n>0?'+'+n:String(n||0);
const tags = () => knownTags(db.songs).map(x=>x.name);
function options(items,value) {
    return '<option value="">'+t('desk.all')+'</option>'+items.map(x=>
        '<option '+(x===value?'selected':'')+'>'+esc(x)+'</option>').join('');
}
function detail() {
    const s=song(screen.id);
    if (!s) return back();
    const guide=s.guideVocal?.url;
    const versions=versionsFor(s,db.songs);
    const edit = tool('edit', t('desk.edit'), s.id);
    const link = s.originalSongId || s.originalSong ? '' :
        button('versionLink', t('song-page.3ad67c9be4d3'), s.id);
    const parent = song(s.originalSongId);
    const parentLink = parent ? button('song', esc(parent.title), parent.id) :
        s.originalSong ? '<span>' + esc(s.originalSong.title) + '</span>' : '';
    page.innerHTML=heading(duration(s.duration),edit + link)+
        `<section class="detail"><div class="meta"><small>${esc(genreOf(s))}</small>
        <h1>${esc(s.title)}</h1>${s.artist?button('artist',esc(s.artist),personKey(s.artist)):''}
        <p>${esc([s.lyricist,s.composer,s.year].filter(Boolean).join(' / '))}</p>
        <p class="score-status">${t('desk.score.' + scoreStatus(s))}</p>
        <div class="songLinks">
        ${button('preview',t('song-page.2c63c54e2e00'),s.id)}
        ${parentLink}${versions.map(x=>button('song',esc(x.versionLabel || x.title),x.id)).join('')}${lyricLines(s).length?button('lyrics',t('desk.lyrics'),s.id):''}
        ${db.users.some(u=>u.id!=='guest')?button('favorite',t('room.favorites'),s.id):''}</div></div>
        <div class="reserve"><h2>${t('desk.key')}</h2>
        <div class="tabs">${button('pitch','−','-1')}<b id="pitch">${signed(screen.pitch)}</b>
        ${button('pitch','+','1')}${button('pitch',t('desk.original'),'0')}</div>
        ${guide?'<h2>'+t('desk.guide.vocal')+'</h2><div class="tabs">'+
        [t('desk.off'),t('desk.low'),t('desk.high')].map((v,i)=>button('guide',v,i,screen.level===i?'active':'')).join('')+'</div>':''}
        ${button('reserve',t('desk.add.to.queue'),'regular','primary')}
        <div class="tabs">${button('reserve',t('desk.sing.next'),'first')}${button('reserve',t('desk.original.key'),'original')}</div>
        </div></section>`;
}
function registerVersion(parentId) {
    if (!song(parentId)) return;
    const versions = db.songs.filter(candidate =>
        candidate.id !== parentId && !candidate.originalSongId && !candidate.originalSong &&
        !versionsFor(candidate, db.songs).length);
    if (!versions.length) return toast(t('desk.noVersionCandidate'), false);
    const choices = versions.map(candidate => '<option value="' + esc(candidate.id) + '">' +
        esc([candidate.title, candidate.artist].filter(Boolean).join(' / ')) + '</option>').join('');
    dialog(t('song-page.3ad67c9be4d3'),
        '<label>' + t('html.9d9204881176') + '<select id="versionSong">' + choices +
        '</select></label><label>' + t('html.62ee990d01ed') +
        '<input id="newVersionLabel" maxlength="100"></label>',
        t('html.866b1f9bf828'), async () => {
            try {
                await change('versionLink', {
                    parentId, childId: $('versionSong').value, label: $('newVersionLabel').value,
                });
                detail();
            } catch (error) {
                toast(error.message, false);
            }
        });
}
function reserve(mode) {
    const s=song(screen.id);
    if (!s) return;
    const key=mode==='original'?0:screen.pitch;
    const guideLevel = [0, .18, .5][screen.level];
    let selectedUser;
    let request;
    const local = ['localhost','127.0.0.1','[::1]'].includes(location.hostname);
    dialog(mode==='first'?t('desk.sing.next'):t('desk.check.reservation'),
        `<strong>${esc(s.title)}</strong><p>${esc(s.artist)} / ${t('desk.key')} ${signed(key)}</p>
        ${roomPages.singerOptions(s.id)}
        <p id="reserveStatus" role="status"></p>
        ${local ? '<a id="openReservationStage" href="/" target="_blank" rel="noopener" hidden>' +
            t('desk.openStage') + '</a>' : ''}`, t('desk.reserve'), async () => {
            if (modal.dataset.busy) return;
            const status = $('reserveStatus');
            const controls = [...modal.querySelectorAll('button,input')].filter(el => !el.disabled);
            const launch = $('openReservationStage');
            modal.dataset.busy = 'true';
            controls.forEach(el => el.disabled = true);
            status.textContent = t('desk.reservationWaiting');
            if (launch) launch.hidden = true;
            try {
                const userId = await selectedUser();
                if (request?.userId !== userId) request = { userId, id: crypto.randomUUID() };
                const result = await channel.send({
                    type: 'command', cmd: 'queue', requestId: request.id,
                    value: { songId: s.id, userId, priority: mode === 'first', key,
                        guide: Boolean(guideLevel), guideLevel },
                });
                if (result.outcome !== 'reserved') {
                    status.textContent = t('desk.reservation.' + (result.outcome || 'unconfirmed'));
                    if (launch && result.outcome === 'offline') launch.hidden = false;
                    return;
                }
                pending = null;
                modal.close();
                if (screen.id === s.id) back();
                toast(t('desk.reservation.reserved'), false);
            } catch (error) {
                status.textContent = error.message + ' ' + t('desk.reservation.unconfirmed');
            } finally {
                controls.forEach(el => el.disabled = false);
                delete modal.dataset.busy;
                if (modal.open) modal.querySelector('[data-do=apply]').focus();
            }
        }, 'wide');
    selectedUser=roomPages.bindSinger(s.id);
}
function reservationSinger(item) {
    if (!item.userId || item.userId === 'guest') return t('desk.guest');
    return db.users.find(user => user.id === item.userId)?.name || t('desk.singerUnknown');
}
function queue() {
    const items=room.queue;
    queueSignature=JSON.stringify(items);
    page.innerHTML=heading(t('desk.queue'))+'<div id="rows">'+(items.map((q,i)=>
        `<div class="queued"><div class="queue-entry"><strong>${i+1}. ${esc(song(q.songId)?.title)}</strong>
        <small>${t('desk.singerLabel')}${esc(reservationSinger(q))} · ${t('desk.key')} ${signed(q.key)}</small></div>
        ${i?button('up',t('desk.up'),q.id):''}${i+1<items.length?button('down',t('desk.down'),q.id):''}
        ${button('remove',t('desk.remove'),q.id)}</div>`).join('')||'<div class="empty">'+t('desk.queue.is.empty')+'</div>')+'</div>';
}
function changeQueue(action,id) {
    const i=room.queue.findIndex(q=>q.id===id);
    const delta=action==='up'?-1:1;
    const item=room.queue[i], neighborId=room.queue[i+delta]?.id;
    const remove=action==='remove';
    if (!item || (!remove && !neighborId)) return;
    dialog(remove?t('desk.remove.from.queue'):t('desk.swap.positions'),'<strong>' + esc(song(item.songId)?.title) + '</strong><p>' + t('desk.singerLabel') +
        esc(reservationSinger(item)) + '</p>',t('desk.confirm'),()=>{
        if (room.queue[i]?.id!==id || (!remove && room.queue[i+delta]?.id!==neighborId))
            return toast(t('touch.queueChanged'),false);
        if (remove) send('remove',id);
        else send('moveQueue',{id,delta,neighborId,songId:item.songId});
    });
}
const mixers={key:t('desk.key'),tempo:t('desk.tempo'),audio:t('desk.music'),mic:t('desk.mic'),echo:t('desk.echo'),guide:t('desk.guide.vocal'),melody:t('desk.guide.melody')};
let openingMedia = null;
function releasePreview() {
    if (!openingMedia) return;
    openingMedia.pause();
    openingMedia.removeAttribute('src');
    openingMedia.load();
    openingMedia = null;
}
function reader(opening) {
    const track = song(screen.id);
    if (!track) return back();
    const title = opening ? t('desk.openingTitle') : t('desk.lyrics');
    page.innerHTML = heading(title) +
        '<section class="reader-page"><header><h2>' + esc(track.title) + '</h2><p>' +
        esc(track.artist || '') + '</p></header><div id="rows" class="reader-content"></div></section>';
    const body = $('rows');
    if (!opening) {
        const lines = lyricLines(track);
        body.innerHTML = '<div class="reader-lyrics">' +
            (lines.length ? lines.map(line => '<p>' + line.segments.map(cue => rubyHTML(cue)).join('') + '</p>').join('') :
                '<p class="empty">' + t('desk.no.lyrics.yet') + '</p>') + '</div>';
        return;
    }
    const start = Math.max(0, vocalBounds(track).start || 0);
    const first = lyricLines(track)[0];
    body.innerHTML = '<div class="opening-preview">' +
        (first ? '<p class="opening-line">' + first.segments.map(cue => rubyHTML(cue)).join('') + '</p>' : '') +
        '<p id="clipInfo"></p></div>';
    const source = track.analysisSource || track;
    if (source.type !== 'file' || !source.url?.startsWith('/media/')) {
        text('clipInfo', t('song-page.63f560db99c2'));
        return;
    }
    text('clipInfo', t('desk.previewTime', { 0: start.toFixed(1) }));
    const media = document.createElement('audio');
    media.id = 'clip';
    media.preload = 'metadata';
    media.src = source.url;
    $('clipInfo').after(media);
    openingMedia = media;
    mountMediaControls(media, { start, length: 15 });
}
function preview(id) {
    if (song(id)) go({ name: 'opening', id });
}
function fineTune() {
    const controls=['lyric','video','score'].map(k=>
        '<div><label for="offset-'+k+'">'+t('room.'+k)+'</label>'+
        button('adjust','−',k+'Earlier')+'<output id="offset-'+k+'"></output>'+
        button('adjust','+',k+'Later')+'</div>');
    dialog(t('desk.fine.tuning'),'<div id="offsets" class="mix">'+controls.join('')+
        '</div><p>'+t('room.adjustHelp')+'</p>', '', null, 'wide');
    $('offsets').dataset.song=room.songId || '';
    sync();
}
function remote() {
    page.innerHTML=heading(t('desk.remote'),button('fineTune',t('desk.fine.tuning')))+
        `<section class="remote"><div class="mix">${Object.entries(mixers).map(([k,label])=>
            `<div><label for="out-${k}">${label}</label>${button('minus','−',k)}
            <output id="out-${k}"></output>${button('plus','+',k)}</div>`).join('')}
            <section class="tabs guide-presets" aria-label="${t('desk.guide.vocal')}">
                ${[t('desk.off'),t('desk.low'),t('desk.high')].map((label, index) =>
                    button('guidePreset', label, [0, .18, .5][index])).join('')}
            </section></div>
        <section class="deck"><div class="deck-heading"><strong id="playing"></strong><span id="playStatus"></span></div>
        <input id="position" type="range" aria-label="${t('room.seek')}" min="0" step="0.1" disabled>
        <div class="tabs transport-keys">
            ${button('command',iconLabel('rewind', '−10 ' + t('desk.s')),'rewind')}
            ${button('command',iconLabel('play', t('desk.play.pause')),'pause','primary')}
            ${button('command',iconLabel('forward', '+10 ' + t('desk.s')),'forward')}
        </div>
        <div class="pair">${button('confirm',t('desk.restart'),'restart')}${button('lyrics',t('desk.lyrics'))}
        ${button('confirm',t('desk.stop'),'stop','danger')}${button('confirm',t('desk.skip'),'next')}</div>
        <div class="tabs">${button('output',t('desk.speakers'),'speakers')}${button('output',t('desk.headphones'),'headphones')}</div>
        </section></section>`;
}
let detailTicket=0;
function drawTake(entry, source, index=0) {
    const results=takeResults(entry,source);
    const item=results[index];
    if (!item) return toast(t('show.missing'),false);
    const tabs=results.map((row,i)=>button('takeMic','MIC '+Number(row.mic),i,i===index?'active':'')).join('');
    if (modal.open) modal.close();
    dialog(esc(entry.song),'<div class="tabs">'+tabs+'</div>'+
        '<div id="takeBody">'+takeDetail(item.result)+'</div>', '', null, 'wide');
    modal.querySelectorAll('[data-do=takeMic]').forEach(b=>{
        b.onclick=()=>{
            for(const choice of b.parentElement.children) choice.classList.toggle('active',choice===b);
            $('takeBody').innerHTML=takeDetail(results[Number(b.dataset.value)].result);
            $('takeBody').scrollTop=0;
        };
    });
}
async function loadTake() {
    const {resultHistoryId:id,resultSource:source}=room;
    if (!id) return;
    const ticket=++detailTicket;
    try {
        let entry=db.history.find(h=>h.id===id);
        if (!takeResults(entry,source).length ||
            (source==='ai' && takeResults(entry,source).length!==entry.results.length)) {
            const latest=await api('/api/library');
            entry=latest.history.find(h=>h.id===id);
        }
        if (ticket!==detailTicket || room.resultHistoryId!==id || modal.open) return;
        drawTake(entry,source);
    } catch (err) {toast(err.message,false);}
}
let sliding=false;
page.addEventListener('input', e=>{
    if (e.target.id==='position') sliding=true;
});
page.addEventListener('change', e=>{
    if (e.target.id==='position') {
        sliding=false;
        send('seek',Number(e.target.value));
    }
});
page.addEventListener('pointercancel',()=>sliding=false);
function sync() {
    const now=song(room.songId);
    const status = room.waitingForAudio ? 'desk.play.waiting' :
        room.phase === 'playing' ? (room.paused ? 'media.pause' : 'desk.now') :
        room.phase === 'results' ? 'desk.play.results' :
        room.phase === 'idle' ? 'desk.idle' : 'desk.play.preparing';
    text('sessionState', t(status));
    text('playStatus', t(status));
    const results=room.phase==='results' && Boolean(room.resultHistoryId);
    $('session').classList.toggle('show-tools',results);
    text('holdText',room.resultPaused?t('show.resume'):t('show.hold'));
    $('roomBar').querySelector('[data-value="stop"]').disabled = room.phase === 'idle';
    text('current',now?.title||t('desk.idle'));
    text('clock',duration(room.time));
    text('next',song(room.queue[0]?.songId)?.title||t('desk.no.reservations'));
    if (screen.name==='queue' && queueSignature!==JSON.stringify(room.queue)) queue();
    if (screen.name!=='remote') return;
    text('playing',now?.title||t('desk.idle'));
    const seek=$('position');
    const playing = room.phase === 'playing' && !room.waitingForAudio;
    seek.disabled = !playing || !room.duration;
    const pause = page.querySelector('[data-value=pause]');
    const canHold = room.phase === 'results';
    const action = canHold ? (room.resultPaused ? 'show.resume' : 'show.hold')
        : playing && !room.paused ? 'media.pause' : 'media.play';
    if (pause.dataset.label !== action) {
        pause.dataset.label = action;
        pause.innerHTML = iconLabel(action === 'media.pause' ? 'pause' : 'play', t(action));
    }
    pause.disabled = !playing && !canHold;
    for (const value of ['rewind', 'forward', 'restart'])
        page.querySelector('[data-value="' + value + '"]').disabled = !playing;
    page.querySelector('[data-value="stop"]').disabled = room.phase === 'idle';
    page.querySelector('[data-value="next"]').disabled = !room.queue.length;
    page.querySelector('.deck [data-do=lyrics]').disabled = !now || !lyricLines(now).length;
    if (!sliding) {
        seek.max=room.duration || 1;
        seek.value=room.time || 0;
    }
    if (modal.open && $('offsets')) {
        if ($('offsets').dataset.song!==(room.songId || '')) modal.close();
        for (const k of ['lyric','video','score'])
            text('offset-'+k,Number(room.offsets?.[k]||0).toFixed(1)+' '+t('desk.s'));
        for (const b of $('offsets').querySelectorAll('button')) b.disabled=room.phase!=='playing';
    }
    const available=guideAvailability(now,room.phase);
    for (const k of Object.keys(mixers)) {
        const off=k==='guide'?!available.vocal:k==='melody'?!available.melody:false;
        text('out-'+k,off?'—':k==='key'?signed(room.key):Math.round((room.mix?.[k]||0)*100)+'%');
        for (const b of page.querySelectorAll('.mix [data-value="'+k+'"]')) b.disabled=off;
    }
    for (const preset of page.querySelectorAll('[data-do=guidePreset]')) {
        const level = room.guideEnabled ? Number(room.mix?.guide || 0) : 0;
        const active = available.vocal && Math.abs(level - Number(preset.dataset.value)) < .001;
        preset.disabled = !available.vocal;
        preset.classList.toggle('active', active);
        preset.setAttribute('aria-pressed', String(active));
    }
    for (const b of page.querySelectorAll('[data-do=output]'))
        b.classList.toggle('active',b.dataset.value===(room.playbackEnvironment||'speakers'));
}
function render() {
    sizing?.disconnect();
    releasePreview();
    sliding=false;
    composing=false;
    const name=screen.name;
    page.dataset.screen=name;
    page.scrollTop=0;
    const selected = ['remote', 'queue', 'users', 'scoring'].includes(name) ? name :
        name === 'profile' ? 'users' : 'home';
    for (const button of $('roomBar').querySelectorAll('button')) {
        const active = button.dataset.do === selected;
        button.classList.toggle('active', active);
        if (active) button.setAttribute('aria-current', 'page');
        else button.removeAttribute('aria-current');
    }
    if (roomPages.draw(screen)) return restorePosition();
    if (name === 'lyrics' || name === 'opening') reader(name === 'opening');
    else if (name==='home') home();
    else if (name==='search') search();
    else if (name==='song') detail();
    else if (name==='remote') remote();
    else if (name==='queue') queue();
    else if (name==='artist') {
        const songs=songsForArtist(searchRows(db,{...screen,field:'all',query:''}),screen.id);
        page.innerHTML=heading(esc(songs[0]?.artist||t('desk.artist')))+'<div id="rows">'+rows(songs)+'</div>';
    } else {
        const genres=name==='genres';
        const values=genres?allGenres(db):tags();
        page.innerHTML=heading(genres?t('desk.genre'):t('desk.tags'))+'<div class="facets">'+
            (values.map(v=>button(genres?'genre':'tag',esc(v),v)).join('')||t('desk.no.tags.yet'))+'</div>';
    }
    restorePosition();
}
function restorePosition() {
    if ($('rows')) $('rows').scrollTop=screen.scroll||0;
    page.querySelectorAll('button,a')[screen.focus]?.focus({preventScroll:true});
    sync();
}
function browse(field='all') {
    return {name:'search',field,query:'',order:'kana',latin:language!=='ja'};
}
document.addEventListener('click',e=>{
    const b=e.target.closest('[data-do]');
    if (!b) return;
    const {do:action,value:v}=b.dataset;
    switch (action) {
        case 'home': return go({name:'home',tab:null},true);
        case 'back': return back();
        case 'queue': case 'remote': case 'genres': case 'tags':
            if (screen.name!==action) go({name:action});
            break;
        case 'more': return dialog(t('desk.more'), '<div class="tools">' +
            tool('add', t('desk.add.song')) + '<a href="/?touch=studio">' +
            t('desk.studio.settings') + '</a></div>');
        case 'versionLink': return registerVersion(v);
        case 'history': case 'users': case 'scoring':
            if (screen.name!==action) go({name:action});
            break;
        case 'tab': screen.tab=v; home(); break;
        case 'search': return go(browse(v));
        case 'genre': case 'tag': return go({...browse(),[action]:v,done:true});
        case 'artist': return go({name:'artist',id:v,
            genre:screen.genre,tag:screen.tag});
        case 'song': return go({name:'song',id:v,pitch:0,level:1});
        case 'key': return key(v);
        case 'submit': return submit();
        case 'clear': screen=browse(screen.field);return render();
        case 'filter': return dialog(t('desk.filter'),
            '<label>'+t('desk.genre')+'<select id="genre">'+options(allGenres(db),screen.genre)+'</select></label>'+
            '<label>'+t('desk.tags')+'<select id="tag">'+options(tags(),screen.tag)+'</select></label>',t('desk.apply'),()=>{
                screen.genre=$('genre').value;screen.tag=$('tag').value;screen.scroll=0;render();
            });
        case 'pitch': screen.pitch=+v?keyValue(screen.pitch+Number(v)):0;text('pitch',signed(screen.pitch));break;
        case 'guide': screen.level=Number(v);detail();break;
        case 'reserve':return reserve(v);
        case 'cancel':modal.close();pending=null;break;
        case 'apply': {
            if ($('reserveStatus')) {
                pending?.();
                break;
            }
            const fn=pending; pending=null; modal.close();fn?.();break;
        }
        case 'preview':return preview(v);
        case 'fineTune':return fineTune();
        case 'take':return loadTake();
        case 'hold':if (room.phase==='results') send('pause');return;
        case 'adjust':
            if (room.phase==='playing' && $('offsets')?.dataset.song===room.songId) send(v);
            return;
        case 'lyrics': {
            const id = v || room.songId;
            if (song(id)) go({ name: 'lyrics', id });
            else toast(t('desk.no.lyrics.yet'), false);
            break;
        }
        case 'up':case 'down':case 'remove':return changeQueue(action,v);
        case 'output':return send('playbackEnvironment',v);
        case 'minus':case 'plus': {
            const up=action==='plus';
            if (v==='key') return send(up?'keyUp':'keyDown');
            return send('mix',{kind:v,value:Math.round(((room.mix?.[v]??1)+(up ? .05:-.05))*100)/100});
        }
        default: return roomPages.action(action,v,b);
        case 'guidePreset': return send('guideLevel', Number(v));
        case 'command':return send(v);
        case 'confirm': {
            if (v === 'stop' && room.phase === 'idle') return;
            const current = room.songId;
            return dialog(b.textContent, esc(song(current)?.title), t('desk.confirm'), () => {
                if (v !== 'stop' || (current === room.songId && room.phase !== 'idle')) send(v);
            });
        }
    }
});
modal.oncancel = event => {
    if (modal.dataset.busy) event.preventDefault();
    else pending = null;
};
modal.addEventListener('click', event => {
    if (event.target !== modal || modal.dataset.busy) return;
    const rect = modal.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) {
        pending = null;
        modal.close();
    }
});
document.addEventListener('keydown',e=>{
    if (e.key==='Escape' && !modal.open && !e.isComposing && !e.target.matches('input,select')) back();
});
$('roomBar').innerHTML = '<strong class="desk-brand">SING<span>ROOM</span></strong>' +
    nav('home', 'search', t('desk.songs')) + nav('queue', 'queue', t('desk.queue')) +
    nav('remote', 'remote', t('desk.remote')) + nav('scoring', 'score', t('desk.scoring')) +
    nav('users', 'artist', t('desk.users')) + nav('more', 'more', t('desk.more')) +
    nav('confirm', 'stop', t('desk.stop'), 'stop');
$('session').innerHTML=button('remote','<small id="sessionState"></small><b id="current"></b><time id="clock"></time>')+
    button('queue','<small>'+t('desk.next')+'</small><b id="next"></b>')+
    button('take',t('show.details'))+button('hold','<span id="holdText"></span>') +
    '<time class="desk-date">' + esc(dateLabel()) + '</time>';
const roomPages=mountRoomPages({page,button,rows,go,back,render,dialog,current:()=>screen});
channel.onmessage=async ({data:d})=>{
    if (d.type==='state') {
        if (d.state.waitingForAudio && !room.waitingForAudio) toast(t('playback.waiting'),false);
        room=d.state;
        sync();
    } else if (d.type==='refresh') {
        try {
            await reload();
            roomPages.status();
            if (language!==(db.settings.language||'ja')) return location.reload();
            if (screen.name==='search') results();
            else if (screen.name==='queue' && !modal.open) queue();
            else if (!modal.open && !['remote','opening','lyrics'].includes(screen.name)) render();
        } catch (err) {toast(err.message,false);}
    }
};
for (const id of ['roomBar', 'page', 'session']) $(id).hidden = false;
render();
sync();
document.body.removeAttribute('data-booting');
channel.postMessage({type:'hello'});
