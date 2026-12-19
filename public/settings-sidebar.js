// SPDX-License-Identifier: GPL-3.0-only
import './sections.js';
import './menu-ui.js';
import { refreshCache } from './cache-ui.js';
import { t } from './i18n.js';
const root = document.getElementById('settingsDialog');
const groups = [...root.querySelectorAll(':scope > .settings-section')].filter((group) => {
    if (group.querySelector('summary')?.textContent.trim() === t('html.8c979670a688')) {
        group.remove();
        return false;
    }
    if (group.children.length > 1) return true;
    group.remove();
    return false;
});
const layout = document.createElement('div');
layout.className = 'settings-layout';
const nav = document.createElement('nav');
nav.className = 'settings-sidebar';
const content = document.createElement('div');
content.className = 'settings-content';
layout.append(nav, content);
root.append(layout);
// Match the song editor's single sticky action bar.
const header = document.createElement('div');
header.className = 'song-editor-topbar settings-topbar';
const actions = root.querySelector(':scope > .dialog-actions');
for (const node of [root.querySelector(':scope > .menu-back'), root.querySelector(':scope > h2')])
    if (node) header.append(node);
if (actions) {
    header.append(...actions.children);
    actions.remove();
}
root.prepend(header);
const reopen = document.getElementById('reopenWindows');
const save = header.querySelector('#saveSettings') || header.querySelector('.primary');
if (reopen) header.insertBefore(reopen, save || null);
header.querySelector('[data-close="settingsDialog"]')?.remove();
const unsaved = document.createElement('span');
unsaved.className = 'editor-unsaved';
unsaved.setAttribute('role', 'status');
unsaved.hidden = true;
unsaved.textContent = t('editor.unsaved');
save.before(unsaved);
// Settings share the same controls in the player and controller. Classify by the
// owned control, never by translated text or the position of a generated group.
const byId = id => document.getElementById(id);
const groupFor = id => byId(id).closest('.settings-section');
const devices = groupFor('mic');
devices.querySelector('summary').textContent = t('room.devices');
function section(key, elements) {
    const group = document.createElement('details');
    group.className = 'settings-section';
    const summary = document.createElement('summary');
    summary.textContent = t(key);
    group.append(summary,...elements);
    return group;
}
const field = id => byId(id).closest('label');
const sound = section('room.sound', [
    field('noiseSuppression'),field('echoCancellation'),field('echoCancellation').nextElementSibling,
    field('echoEnabled'),field('echoEnabled').nextElementSibling,field('echoLevel'),field('echoDelay'),
]);
const scoring = section('room.criteria', [
    field('scoring'),field('experimentalCenteredPitch'),byId('centeredPitchHelp'),
    field('octaveScoring'),root.querySelector('.precision-settings'),
]);
const categories = {
    audio:[devices,groupFor('micTestStart'),groupFor('leakMicIndex'),sound,scoring],
    studio:[groupFor('lyricFont'),groupFor('standbyBgmFile'),groupFor('assetKind'),groupFor('newGenre')],
};
const included = new Set(Object.values(categories).flat());
categories.system = groups.filter(group => !included.has(group));
const rail = document.createElement('div');
rail.className='studio-rail';
layout.prepend(rail);
const search=document.createElement('input');
search.type='search';
search.dataset.transient='';
search.placeholder=t('room.findSetting');
search.setAttribute('aria-label',search.placeholder);
rail.append(search,nav);
const title=document.createElement('h3');
content.prepend(title);
const links=new Map();
const empty=document.createElement('p');
empty.textContent=t('room.noSetting');
empty.hidden=true;
empty.setAttribute('role','status');
function activate(selected) {
    for (const [group,btn] of links) {
        if (!group.hidden && group!==selected) {
            for (const stop of group.querySelectorAll('#micTestStop,#leakTestStop'))
                if (!stop.disabled) stop.click();
        }
        group.hidden=group!==selected;
        group.open=true;
        btn.setAttribute('aria-current',group===selected?'page':'false');
    }
    title.textContent=links.get(selected).textContent;
    content.scrollTop=0;
    if (selected.contains(byId('cacheItems'))) refreshCache();
}
for (const [key,items] of Object.entries(categories)) {
    const list=document.createElement('div');
    const heading=document.createElement('strong');
    heading.textContent=t('room.section.'+key);
    list.append(heading);
    nav.append(list);
    for (const group of items) {
        const summary=group.querySelector('summary');
        const btn=document.createElement('button');
        btn.type='button';
        btn.textContent=summary.textContent.trim();
        btn.onclick=()=>activate(group);
        btn.dataset.section=group.querySelector('[id]')?.id || key;
        links.set(group,btn);
        list.append(btn);
        summary.hidden=true;
        group.hidden=true;
        content.append(group);
    }
}
nav.append(empty);
save.type='button';
function filter() {
    const query=search.value.trim().normalize('NFKC').toLowerCase();
    for (const [group,btn] of links) {
        const labels=[...group.querySelectorAll('label,summary,h3,h4,button')];
        btn.hidden=!!query && !labels.some(label=>label.textContent.normalize('NFKC').toLowerCase().includes(query));
        btn.parentElement.hidden=!btn.parentElement.querySelector('button:not([hidden])');
    }
    empty.hidden=!!nav.querySelector('button:not([hidden])');
}
search.oninput=filter;
search.onkeydown=e=>{
    if (e.isComposing) return;
    if (e.key==='Enter') {
        e.preventDefault();
        nav.querySelector('button:not([hidden])')?.click();
    } else if (e.key==='Escape' && search.value) {
        e.preventDefault();
        search.value='';
        filter();
    }
};
activate(devices);
root.addEventListener('close',()=>{
    search.value='';
    filter();
    activate(devices);
    rail.scrollTop=0;
});
root.addEventListener('invalid',event=>{
    const group=event.target.closest('.settings-section');
    if (links.has(group)) {
        search.value='';
        filter();
        activate(group);
    }
},true);
