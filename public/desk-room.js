// SPDX-License-Identifier: GPL-3.0-only
import { $, db, api, change, toast } from './shared.js';
import { t, language } from './i18n.js';
import { esc } from './model.js';
import { userHistory, userRange, recommendations } from './users-model.js';
import { controlIcon } from './control-icons.js';
import { takeDetail } from './stage-view.js';
import { aiResultHTML } from './ai-scoring-ui.js';
import { combineResults } from './performance-model.js';
import { noteName } from './engine.js';

const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const person = id => db.users.find(user => user.id === id);
const nameOf = user => user.id === 'guest' ? t('desk.guest') : user.name;
const portrait = user => {
    const src = /^\/media\/[\w-]+\.(png|jpg|jpeg|webp)$/i.test(user.icon) ? user.icon : 'avatar.svg';
    return '<img class="portrait" alt="" src="' + esc(src) + '">';
};
const activeMode = () => db.settings.scoring === false ? 'off' :
    db.settings.aiScoring === true ? 'ai' : 'normal';
const modeName = mode => mode === 'off' ? t('desk.off') : t('scoring.' + mode);

export function mountRoomPages({ page, button, rows, go, back, render, dialog, current }) {
    const header = $('roomBar');
    let saving = false;
    let request = 0;
    function status() {
        const control = header.querySelector('[data-do=scoring]');
        control.querySelector('.control-label').textContent =
            activeMode() === 'off' ? t('desk.scoring') : modeName(activeMode());
        control.title = t('room.inUse') + ' ' + modeName(activeMode());
    }
    const storedResults = entry => entry.results || (entry.result ? [{ mic: 1, result: entry.result }] : []);
    const resultKey = entry => entry.id ||
        JSON.stringify([entry.date, entry.userId, entry.songId, entry.song]);
    function historyRows(items) {
        if (!items.length) return '<p class="empty">' + t('desk.no.songs.sung.yet') + '</p>';
        const songs = new Set(db.songs.map(s => s.id));
        return items.map(h => {
            const scores = storedResults(h).filter(r => r.result?.valid && Number.isFinite(r.result.score))
                .map(r => r.result.score.toFixed(2)).join(' / ');
            const date = new Date(h.date);
            const info = [h.artist, isNaN(date) ? '' : date.toLocaleDateString(language)].filter(Boolean);
            const body = '<strong>' + esc(h.song) + '</strong><small>' + esc(info.join(' · ')) +
                '</small><span>' + esc(scores) + '</span>';
            const track = songs.has(h.songId) ? button('song', body, h.songId, 'record') :
                '<div class="record">' + body + '</div>';
            const details = (storedResults(h).length || h.aiResults?.length)
                ? button('pastResult', controlIcon('score') + t('show.details'), resultKey(h), 'history-score')
                : '';
            return '<div class="history-row">' + track + details + '</div>';
        }).join('');
    }
    function users() {
        const cards = db.users.map(user => button('profile',
            portrait(user) + '<b>' + esc(nameOf(user)) + '</b>', user.id, 'user-tile'));
        cards.push(button('personEdit','<span>＋</span>' + t('room.add'), '', 'user-tile'));
        page.innerHTML = '<h1>' + t('desk.users') + '</h1><div class="people-grid">' + cards.join('') + '</div>';
    }
    function profile(screen) {
        const user = person(screen.id);
        if (!user) return back();
        const history = userHistory(db.history, user.id);
        const guest = user.id === 'guest';
        const range = guest ? null : userRange(history);
        const tabs = guest ? ['history'] : ['history', 'favorites', 'suggestions'];
        const tab = tabs.includes(screen.tab) ? screen.tab : tabs[0];
        const ids = new Map(db.songs.map(s => [s.id,s]));
        let content = '';
        if (tab === 'history') content = historyRows(history);
        else {
            const list = tab === 'favorites' ? (user.favorites || []).map(id => ids.get(id)).filter(Boolean)
                : history.some(h => ids.has(h.songId)) ? recommendations(db.songs, history) : [];
            content = list.length ? rows(list) :
                '<p class="empty">' + t('room.empty.' + tab) + '</p>';
        }
        page.innerHTML = `<div class="heading profile-heading">
            ${button('back', controlIcon('back') + t('desk.backToUsers'))}
        </div><section class="person-page">
            <div class="identity">
                ${portrait(user)}<h1>${esc(nameOf(user))}</h1>
                <p>${t('room.performances')}　${history.length}</p>
                ${guest ? '' : '<p>' + t('room.range') + '　' +
                    (range ? noteName(range[0]) + ' – ' + noteName(range[1]) : '—') + '</p>'}
                <p>${t('desk.guide.melody')}　${user.settings?.guide ? t('room.on') : t('desk.off')}</p>
                ${button('personEdit', t('room.edit'), user.id)}
            </div>
            <section class="browse"><div class="tabs">${tabs.map(k =>
                button('profileTab',t('room.' + k),k,k===tab?'active':'')).join('')}</div>
            <div id="rows">${content}</div></section></section>`;
    }
    async function save(action, args) {
        if (saving) return;
        saving = true;
        try {
            await change(action,args);
            render();
            toast(t('room.saved'),false);
        } catch (err) {
            toast(err.message,false);
        } finally {
            saving = false;
        }
    }
    function edit(id) {
        const user = id ? person(id) : {name:'', id:crypto.randomUUID(), settings:{}};
        if (!user) return;
        const guest = id === 'guest';
        const modal = $('confirm');
        dialog(id ? t('room.edit') : t('room.add'), `
            <form id="personForm">
                <label>${t('room.name')}<input name="name" maxlength="80" required
                    value="${esc(nameOf(user))}" ${guest?'readonly':''}></label>
                <label>${t('room.image')}<input type="file" name="photo" accept="image/png,image/jpeg,image/webp"></label>
                <label class="check-line"><input type="checkbox" name="guide"
                    ${user.settings?.guide?'checked':''}>${t('desk.guide.melody')}</label>
                <p role="alert" id="personError"></p>
                <button class="primary" type="submit">${t('room.save')}</button>
            </form>
            ${id ? '<div class="actions">' + button('eraseHistory',t('room.erase'),id,'danger') +
                (guest?'':button('erasePerson',t('room.delete'),id,'danger')) + '</div>' : ''}`);
        const form = $('personForm');
        form.onsubmit = async event => {
            event.preventDefault();
            if (saving) return;
            const fields = new FormData(form);
            const name = fields.get('name').trim();
            const file = fields.get('photo');
            if (!name) {
                $('personError').textContent = t('room.required');
                return;
            }
            saving = true;
            modal.oncancel = e => e.preventDefault();
            for (const el of modal.querySelectorAll('button,input')) el.disabled = true;
            try {
                let icon = user.icon || '';
                if (file.name) {
                    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 8 * 1024 ** 2)
                        throw Error(t('users-ui.4e89419ba59d'));
                    icon = (await api('/api/upload?name=' + encodeURIComponent(file.name),
                        {method:'POST',body:file})).url;
                }
                if (id && !person(id)) throw Error(t('room.changed'));
                await change('user',{user:{id:user.id,name,icon,settings:{guide:fields.has('guide')}}});
                modal.close();
                render();
                toast(t('room.saved'),false);
            } catch (err) {
                $('personError').textContent = err.message;
            } finally {
                saving = false;
                modal.oncancel = null;
                for (const el of modal.querySelectorAll('button,input')) el.disabled = false;
            }
        };
    }
    function favorites(id, singer) {
        const profiles = db.users.filter(u=>u.id!=='guest' && (!singer || u.id===singer));
        if (!profiles.length) return;
        dialog(t('room.favorites'), '<div class="tools">' + profiles.map(u => {
            const selected = u.favorites?.includes(id);
            return button(selected?'unstar':'star', portrait(u) + esc(u.name) +
                '　' + (selected?t('room.removeFavorite'):t('room.addFavorite')),u.id);
        }).join('') + '</div>');
        $('confirm').dataset.track = id;
    }
    function modelTools() {
        if (!local || saving) return;
        dialog(t('room.model'), `<p>${t('ai.model.help')}</p>
            <label>${t('ai.device')}<select id="processor">
            ${['cpu','auto','cuda'].map(key => '<option value="'+key+'">'+t('ai.device.'+key)+'</option>').join('')}
            </select></label><p>${t('ai.load')}</p>
            <div class="tools">${button('register',t('ai.model.installed'))}
            <input id="modelFile" type="file" accept=".ckpt" hidden>
            ${button('modelFile',t('ai.model.choose'))}</div>`,
            t('room.save'),()=>save('settings',{settings:{aiScoringDevice:$('processor').value}}));
        $('processor').value = db.settings.aiScoringDevice || 'cpu';
        $('modelFile').onchange = e=>{
            if (e.target.files[0]) confirmModel(e.target.files[0]);
        };
    }
    function confirmModel(file) {
        if (!local || saving) return;
        $('confirm').close();
        dialog(t('ai.model.confirm'), t('ai.model.trust'), t('desk.confirm'),async()=>{
            if (saving) return;
            saving=true;
            try {
                await api('/api/ai-scoring/'+(file?'model':'model-installed'), {
                    method:'POST',
                    headers:{'Content-Type':'application/octet-stream','X-Singroom-Trusted-Model':'yes'},
                    body:file || new Uint8Array(),
                });
                toast(t('ai.model.saved'),false);
            } catch (err) {toast(err.message,false);}
            finally {saving=false;render();}
        });
    }
    function scoring(screen) {
        const mode = screen.mode || activeMode();
        const choice = mode === 'off' ? 'normal' : mode;
        const ai = choice === 'ai';
        page.innerHTML = `<h1>${t('scoring.title')}</h1>
            <section class="score-page">
                <div class="modes">${['normal','ai'].map(k=>button('mode',modeName(k),k,
                    choice===k?'active':'')).join('')}
                    ${activeMode()!=='off'?button('setMode',t('scoring.off'),'off','danger'):''}
                </div>
                <section class="explain">
                    <p>${t('room.inUse')}　<strong>${modeName(activeMode())}</strong></p>
                    <h2>${modeName(choice)}</h2><p>${t('scoring.description.'+choice)}</p>
                    ${ai ? `<p>${t('ai.privacy')}</p>
                        <strong id="modelState" role="status">${t('ai.checking')}</strong>
                        <div class="tabs">${button('mode',t('ai.refresh'),'ai')}
                        ${local?button('modelTools',t('room.model')):''}</div>` : ''}
                    ${button('setMode',t('scoring.enable.'+choice),choice,'primary')}
                </section></section>`;
        const enable = page.querySelector('.explain .primary');
        enable.setAttribute('aria-disabled',String(ai || activeMode()===choice));
        if (!ai) return;
        const ticket = ++request;
        api('/api/ai-scoring/status').then(info=>{
            if (ticket !== request || !enable.isConnected) return;
            $('modelState').textContent = t(info.ready?'ai.ready':info.installed?'ai.needModel':'ai.needSetup');
            enable.setAttribute('aria-disabled', String(!info.ready || activeMode()===choice));
        }).catch(err=>{
            if (ticket === request && enable.isConnected) $('modelState').textContent = err.message;
        });
    }
    async function commitMode(mode, trigger) {
        if (saving || trigger.getAttribute('aria-disabled')==='true') return;
        trigger.setAttribute('aria-disabled','true');
        saving = true;
        try {
            if (mode==='ai' && !(await api('/api/ai-scoring/status')).ready) throw Error(t('ai.needSetup'));
            if (!trigger.isConnected) return;
            await change('settings',{settings:{scoring:mode!=='off',aiScoring:mode==='ai'}});
            render();
            toast(t('room.saved'),false);
        } catch (err) {
            render();
            toast(err.message,false);
        } finally {saving=false;}
    }
    function historicalResult(screen) {
        const entry = db.history.find(row => resultKey(row) === screen.id);
        if (!entry) return back();
        const normal = storedResults(entry).filter(item => item?.result);
        const results = normal.length > 1 && db.settings.resultGrouping === 'combined'
            ? [{ mic: null, result: combineResults(normal) }]
            : normal;
        const entries = results.map(item => '<section class="history-take"><h2>' +
            (item.mic == null ? t('player.08b602275aee') : 'MIC ' + esc(item.mic)) +
            '</h2>' + takeDetail(item.result) + '</section>').join('');
        page.innerHTML = '<div class="heading">' + button('back', controlIcon('back') + t('desk.back')) +
            '<h1>' + esc(entry.song) + '</h1></div><div id="rows" class="history-takes">' +
            entries + aiResultHTML(entry.aiResults) + '</div>';
    }
    function draw(screen) {
        status();
        if (screen.name==='users') users();
        else if (screen.name==='profile') profile(screen);
        else if (screen.name==='history') {
            page.innerHTML = button('back',t('desk.back')) + '<h1>'+t('desk.full.history')+
                '</h1><div id="rows">'+ historyRows(db.history) + '</div>';
        } else if (screen.name==='scoring') scoring(screen);
        else if (screen.name === 'pastResult') historicalResult(screen);
        else return false;
        return true;
    }
    function action(key, value, b) {
        const screen = current();
        switch (key) {
            case 'pastResult': return go({ name: 'pastResult', id: value });
            case 'profile': return go({name:key,id:value});
            case 'profileTab': screen.tab=value;screen.scroll=0;screen.focus=-1;return render();
            case 'personEdit': return edit(value);
            case 'erasePerson': case 'eraseHistory': {
                const remove = key==='erasePerson';
                const user = person(value);
                if (!user || (remove && value==='guest')) return;
                $('confirm').close();
                return dialog(esc(nameOf(user)), t(remove?'users-ui.e8309d298ba0':'users-ui.6f1df905679d'),
                    t('desk.confirm'),()=>remove?save('deleteUser',{id:value}):save('clearHistory',{userId:value}));
            }
            case 'favorite': return favorites(value);
            case 'star': case 'unstar': {
                const songId = $('confirm').dataset.track;
                $('confirm').close();
                return save('favorite',{userId:value,songId,enabled:key==='star'});
            }
            case 'mode': screen.mode=value; return render();
            case 'setMode': return commitMode(value,b);
            case 'modelTools': return modelTools();
            case 'register': return confirmModel();
            case 'modelFile': return $('modelFile')?.click();
        }
    }
    function singerOptions(songId) {
        const names = db.users.map(user =>
            '<label><input name="singer" type="radio" value="'+esc(user.id)+'" '+
            (user.id==='guest'?'checked':'')+'>'+portrait(user)+'<b>'+esc(nameOf(user))+'</b></label>');
        return '<fieldset class="singers"><legend>'+t('desk.singer')+'</legend>'+
            '<div>'+names.join('')+'</div></fieldset>'+
            '<label class="check-line" id="reserveFavorite" hidden><input type="checkbox" id="starSong">'+
            t('room.favorites')+'</label>';
    }
    function bindSinger(songId) {
        const choice = () => person($('confirm').querySelector('[name=singer]:checked')?.value);
        const sync = () => {
            const user = choice();
            $('reserveFavorite').hidden = !user || user.id==='guest';
            $('starSong').checked = Boolean(user?.favorites?.includes(songId));
        };
        $('confirm').querySelector('.singers').onchange=sync;
        sync();
        return async () => {
            const user = choice();
            if (!user) throw Error(t('room.changed'));
            const enabled = $('starSong').checked;
            if (user.id!=='guest' && enabled!==Boolean(user.favorites?.includes(songId)))
                await change('favorite',{songId,userId:user.id,enabled});
            return user.id;
        };
    }
    return { draw, action, status, singerOptions, bindSinger };
}

