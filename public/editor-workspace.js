import { t as uiText } from './i18n.js';
import './people-pickers.js';
import { setupTimelinePanes } from './timeline-panes.js';
// SPDX-License-Identifier: GPL-3.0-only
// Rearrange existing nodes: IDs, event handlers, drafts and undo ownership stay intact.
import { change, db, toast } from './shared.js';
import { bindTimelineTransport, jumpToTimelineItem, findTimelineLyrics } from './timeline.js';
const $ = (id) => document.getElementById(id);
const make = (tag, cls, text) => {
    const node = document.createElement(tag);
    node.className = cls;
    if (text) node.textContent = text;
    return node;
};
const root = $('timelineDialog'),
    toolbar = root.querySelector('.timeline-tools');
// Tool groups stay visible during playback. Moving the original controls preserves
// import transactions, selection, undo and the single media clock.
const shelf = make('section', 'cut-tools');
const strip = make('div', 'cut-tabs');
shelf.append(strip);
root.append(shelf);
strip.setAttribute('aria-label', uiText('desk.tools'));
const menu = (title, nodes) => {
    const tab = make('button', '', title);
    const panel = make('div', 'cut-panel');
    tab.type = 'button';
    panel.id = 'cut-tools-' + strip.childElementCount;
    tab.setAttribute('aria-controls', panel.id);
    strip.append(tab);
    shelf.append(panel);
    for (const node of nodes) if (node) panel.append(node);
    tab.onclick = () => {
        for (const b of strip.children) {
            b.setAttribute('aria-pressed', String(b === tab));
            $(b.getAttribute('aria-controls')).hidden = b !== tab;
        }
    };
    panel.hidden = true;
    return panel;
};
menu(uiText('editor-workspace.36f1fdb2a7fb'), [
    $('timelineImport'),
    $('timelineExport'),
    $('timelineTempoOpen'),
    $('timelineRestoreMode'),
]);
menu(uiText('editor-workspace.b9a291cea9d9'), [
    $('timelineSyncOpen'),
    $('timelineTapOpen'),
    $('timelineRubyGenerate'),
    root.querySelector('.timeline-correction-tools'),
]);
const viewMenu = menu(uiText('editor-workspace.17efc6654ed2'), [
    root.querySelector('.timeline-preview-options'),
    $('timelineFollow').closest('label'),
]);
const operationMenu = menu(uiText('editor-workspace.ed31fbb483ee'), []);
operationMenu.append($('timelineWheel').closest('label'));
menu(uiText('editor-workspace.1fbb55c11dfd'), [root.querySelector('.timeline-source-selectors')]);
const pending = make('section', 'editor-import-tray');
pending.setAttribute('aria-label', uiText('editor-workspace.4c8674270566'));
for (const id of [
    'timelineMidiFile',
    'timelineMidiTrack',
    'timelineImportOptions',
    'timelineImportTrack',
])
    pending.append($(id));
toolbar.after(pending);
root.querySelector('.timeline-actions').remove();

const top = root.querySelector('.timeline-editor-top'),
    inspector = make('section', 'editor-inspector');
const selectionHead = make('div', 'selection-navigation');
selectionHead.append(make('h3', '', uiText('editor-workspace.e36b913f185e')));
for (const kind of ['cue', 'note']) {
    for (const direction of [-1, 1]) {
        const key = (direction < 0 ? 'prev' : 'next') + (kind === 'cue' ? 'Cue' : 'Note');
        const button = make('button', '', uiText('editor.' + key));
        button.type = 'button';
        button.id = 'jump' + key[0].toUpperCase() + key.slice(1);
        button.dataset.jumpKind = kind;
        button.dataset.jumpDirection = direction;
        button.onclick = () => jumpToTimelineItem(kind, direction);
        selectionHead.append(button);
    }
}
inspector.append(selectionHead, $('timelineFields'), $('timelineRubyPreview'));
top.prepend(inspector);
const preview = $('timelineSharedPreview');
preview.prepend(make('h3', '', uiText('editor-workspace.a65ad6680b94')));
const selectionPanel = make('div', 'editor-selection-panel');
for (const node of [...inspector.children]) selectionPanel.append(node);
inspector.append(selectionPanel, $('timelineTempoPanel'), $('timelineRestoreSelection'));
const inspectorBack = make('button', '', uiText('editor-workspace.f4143258e3d5'));
inspectorBack.type = 'button';
inspectorBack.hidden = true;
inspector.append(inspectorBack);
function inspectorMode(mode) {
    selectionPanel.hidden = mode !== 'selection';
    $('timelineTempoPanel').hidden = mode !== 'tempo';
    $('timelineRestoreSelection').hidden = mode !== 'restore';
    inspectorBack.hidden = mode === 'selection';
}
for (const [id, mode] of [
    ['timelineTempoOpen', 'tempo'],
    ['timelineRestoreMode', 'restore'],
])
    $(id).addEventListener('click', () => inspectorMode(mode));
inspectorBack.onclick = () => {
    $('timelineRestoreCancel').click();
    inspectorMode('selection');
};
$('timelineRestoreCancel').addEventListener('click', () => inspectorMode('selection'));
$('timelineRestore').addEventListener('click', () => {
    if ($('timelineRestoreSelection').hidden) inspectorMode('selection');
});
new MutationObserver(() => {
    if (root.open) inspectorMode('selection');
}).observe(root, { attributes: true, attributeFilter: ['open'] });

const transport = $('timelineTransportSlot').querySelector('.preview-transport');
$('timelineAudio').controls = false;
$('timelineAudio').hidden = true;
const controls = make('div', 'editor-transport');
controls.dataset.transient = '';
controls.innerHTML = uiText('editor-workspace.ebdd1f2af15f');
transport.prepend(controls);
transport.append($('timelineSelection'));
const time = (value) => {
    const ms = Math.round(Math.max(0, Number(value) || 0) * 1000);
    return `${String(Math.floor(ms / 60000)).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
};
let seekHeld = false;
const api = bindTimelineTransport(({ time: at, duration, playing }) => {
    $('editorSeek').max = String(duration);
    if (!seekHeld) $('editorSeek').value = String(at);
    $('editorSeek').setAttribute('aria-valuetext', time(at));
    $('editorClock').textContent = `${time(at)} / ${time(duration)}`;
    $('editorPlay').textContent = playing
        ? uiText('editor-workspace.940de5144800')
        : uiText('editor-workspace.b3ffe96bce0e');
    $('editorPlay').setAttribute('aria-pressed', String(playing));
});
$('editorPlay').onclick = () => api.toggle();
$('editorRewind').onclick = () => api.seek(0);
$('editorSeek').oninput = (e) => api.seek(Number(e.target.value));
$('editorSeek').onpointerdown = () => (seekHeld = true);
for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'])
    $('editorSeek').addEventListener(event, () => (seekHeld = false));

$('editorVolume').oninput = (e) => ($('timelineAudio').volume = Number(e.target.value));
const fit = make('button', '', uiText('editor-workspace.454f55f70ccf'));
fit.type = 'button';
fit.title = uiText('editor-workspace.96b2161ceaf3');
$('timelineZoom').parentElement.append(fit);
fit.onclick = () => {
    const seconds = Number($('editorSeek').max) || 10,
        zoom = $('timelineZoom');
    zoom.value = String(
        Math.max(
            Number(zoom.min),
            Math.min(Number(zoom.max), ($('timelineViewport').clientWidth - 20) / (seconds + 5)),
        ),
    );
    zoom.dispatchEvent(new Event('input', { bubbles: true }));
    $('timelineViewport').scrollLeft = 0;
};
// Range input events share the existing seek path; no second timer/audio instance.

// Song editing uses a persistent category rail. Validation can reveal hidden sections.
const form = $('songForm'),
    groups = [...form.querySelectorAll(':scope > .settings-section')];
const nav = make('nav', 'editor-category-nav');
nav.setAttribute('aria-label', uiText('editor-workspace.1a3adb36ea81'));
nav.dataset.transient = '';
form.prepend(nav);
form.classList.add('desktop-song-editor');
function activate(group) {
    for (const [i, item] of groups.entries()) {
        item.hidden = item !== group;
        item.open = item === group;
        nav.children[i].setAttribute('aria-current', item === group ? 'page' : 'false');
    }
    $('addDialog').scrollTop = 0;
}
for (const group of groups) {
    const summary = group.querySelector('summary');
    summary.tabIndex = -1;
    summary.addEventListener('click', (e) => e.preventDefault());
    const button = make('button', '', summary.textContent);
    button.type = 'button';
    button.onclick = () => activate(group);
    nav.append(button);
}
form.addEventListener(
    'invalid',
    (e) => {
        const group = e.target.closest('.settings-section');
        if (groups.includes(group)) activate(group);
    },
    true,
);
if (groups.length) activate(groups[0]);
new MutationObserver(() => {
    if ($('addDialog').open && groups.length) activate(groups[0]);
}).observe($('addDialog'), { attributes: true, attributeFilter: ['open'] });

// One top action row; removing duplicate cancel buttons preserves the existing back guard.
const head = make('div', 'editor-topbar');
root.prepend(head);
head.append(root.querySelector('.menu-back'), toolbar, $('timelineApply'));
const draftTitle = make('strong', 'timeline-draft-title');
const draftStatus = make('span', 'editor-unsaved', uiText('editor.unsaved'));
draftStatus.hidden = true;
draftStatus.setAttribute('role', 'status');
$('timelineApply').before(draftTitle, draftStatus);
new MutationObserver(() => {
    if (!root.open) return;
    draftTitle.textContent =
        form.elements.namedItem('title').value.trim() || uiText('editor.untitled');
    draftTitle.title = draftTitle.textContent;
}).observe(root, { attributes: true, attributeFilter: ['open'] });
$('timelineApply').textContent = uiText('editor.applyDraft');
$('timelineApply').title = uiText('editor-workspace.66712c2c5c17');
root.querySelector(':scope > h2')?.remove();
$('timelineClose').hidden = true;
root.querySelector('.timeline-footer').hidden = true;
const songHead = make('div', 'song-editor-topbar');
$('addDialog').prepend(songHead);
const save = form.querySelector('button[type=submit]');
save.setAttribute('form', 'songForm');
songHead.append($('addDialog').querySelector('.menu-back'), $('editHeading'), save);
const unsaved = document.createElement('span');
unsaved.className = 'editor-unsaved';
unsaved.setAttribute('role', 'status');
unsaved.hidden = true;
unsaved.textContent = uiText('editor.unsaved');
save.before(unsaved);
form.querySelector('.section-label')?.remove();
form.querySelector('.dialog-actions').hidden = true;
const previewButton = make('button', '', uiText('editor-workspace.0f1d93d93977'));
previewButton.classList.add('preview-editor-entry');
previewButton.type = 'button';
previewButton.onclick = () => $('openTimeline').click();
nav.append(previewButton);
nav.append($('editMaintenance'));
$('editMaintenance').open = true;
$('editMaintenance').querySelector('summary').tabIndex = -1;
// Persist editor preferences in UserData settings, not release files or a port-specific browser store.
let preferenceChain = Promise.resolve();
for (const id of ['timelineWheel', 'timelineFollow', 'timelineMainPreview']) {
    const field = $(id),
        key = 'editor' + id.slice(8);
    if (typeof db.settings[key] === 'boolean') field.checked = db.settings[key];
    field.addEventListener('change', () => {
        const value = field.checked;
        preferenceChain = preferenceChain
            .then(() => change('settings', { settings: { [key]: value } }))
            .catch((e) => toast(e.message));
    });
}

transport.append($('timelineZoom').closest('label'));
const unifyLabel = make('label', '');
const unified = document.createElement('input');
unified.type = 'checkbox';
unified.id = 'timelineUnified';
unifyLabel.append(unified, document.createTextNode(uiText('editor-workspace.d6705836706b')));
unifyLabel.dataset.transient = '';
operationMenu.append(unifyLabel);
unified.checked = db.settings.editorUnified === true;
const setPaneRatio = setupTimelinePanes({
    svg: $('timelineSvg'),
    viewport: $('timelineViewport'),
    zoom: $('timelineZoom'),
    unified,
    onPreference: (value) => {
        preferenceChain = preferenceChain
            .then(() => change('settings', { settings: { editorUnified: value } }))
            .catch((e) => toast(e.message));
    },
});
for (const [mode, ratio] of [
    ['captions', 0.8],
    ['balanced', 0.5],
    ['notes', 0.2],
]) {
    const preset = make('button', '', uiText('editor.view.' + mode));
    preset.type = 'button';
    preset.dataset.paneView = mode;
    preset.onclick = () => {
        if (unified.checked) {
            unified.checked = false;
            unified.dispatchEvent(new Event('change'));
        }
        setPaneRatio(ratio);
    };
    viewMenu.append(preset);
}

new MutationObserver(() => {
    if (root.open) $('timelineMainPreview').checked = db.settings.editorMainPreview === true;
}).observe(root, { attributes: true, attributeFilter: ['open'] });

// The transport stays with the tracks. The monitor and selection share the right dock.
const left = root.querySelector('.timeline-left');
const dock = make('aside','cut-dock');
top.replaceWith(shelf);
dock.append(preview, inspector);
left.after(dock);
shelf.after($('timelineTransportSlot'));
strip.firstElementChild.click();
const partField = $('timelinePart');
const partChoices = make('div','part-choices');
partChoices.setAttribute('role','group');
partChoices.setAttribute('aria-label',partField.parentElement.firstChild.textContent.trim());
partField.hidden = true;
partField.parentElement.after(partChoices);
for (const option of partField.options) {
    const choice = make('button','',option.textContent.trim());
    choice.type='button';
    choice.dataset.partChoice = option.value;
    choice.onclick = () => {
        partField.value=option.value;
        partField.dispatchEvent(new Event('change',{bubbles:true}));
    };
    partChoices.append(choice);
}

// Metadata flows from naming to credits. Keep the real inputs, file handles and
// validation under the original form, including the three person lookup bindings.
const titles = make('section','song-names');
const credits = make('section','song-credits');
const basic = groups[0];
const oldGrids = basic.querySelectorAll(':scope > .form-grid');
for (const key of ['title','titleReading','artist','artistReading'])
    titles.append(form.elements.namedItem(key).closest('label'));
titles.append($('makeReadings'));
for (const key of ['lyricist','composer','year'])
    credits.append(form.elements.namedItem(key).closest('label'));
basic.append(titles,credits);
for (const grid of oldGrids) if (!grid.childElementCount) grid.remove();
songHead.insertBefore(previewButton,save);
const sectionTitle = make('strong','section-title');
nav.before(sectionTitle);
const manage = $('editMaintenance');
form.append(manage);
manage.classList.add('song-management');
const updateTitle = () => {
    sectionTitle.textContent = form.elements.namedItem('title').value.trim() || uiText('editor.untitled');
};
form.addEventListener('input',updateTitle);
new MutationObserver(updateTitle).observe($('addDialog'), {attributes:true,attributeFilter:['open']});

// Search in the active draft. A result is valid until the next timeline change.
const findPanel = menu(uiText('desk.locate'), []);
const lineInput = make('input','find-line');
lineInput.type='search';
lineInput.placeholder=uiText('desk.lyricSearch');
lineInput.setAttribute('aria-label',lineInput.placeholder);
const lineCount=make('span','');
const lineList=make('div','line-list');
findPanel.append(lineInput,lineCount,lineList);
function showMatches() {
    if (findPanel.hidden || !root.open) return;
    const found = findTimelineLyrics(lineInput.value);
    lineCount.textContent = found.length+' '+uiText('desk.lines');
    lineList.replaceChildren(...found.map(item => {
        const b=make('button','',time(item.start)+'   '+item.text);
        b.type='button';
        b.onclick=()=>jumpToTimelineItem('cue',0,item.index);
        return b;
    }));
}
lineInput.oninput=showMatches;
lineInput.onkeydown=e=>{
    if (e.key==='Enter' && !e.isComposing) {
        e.preventDefault();
        lineList.firstElementChild?.click();
    }
};
strip.lastElementChild.addEventListener('click',()=>{
    showMatches();
    lineInput.focus();
});
root.addEventListener('timelinechange',showMatches);
root.addEventListener('close',()=>{
    strip.firstElementChild.click();
    lineInput.value='';
    lineList.replaceChildren();
});

// Fixed, short source choices need no dropdown. The existing field owns the value.
for (const id of ['sourceType','visualType','vocalSourceType','lyricProvider']) {
    const field=$(id);
    if (!field || !field.options.length || field.options.length>5) continue;
    const label=field.closest('label');
    if (!label) continue;
    if (field.options.length===1) {
        label.hidden=true;
        continue;
    }
    const bar=make('div','source-choices');
    bar.setAttribute('role','group');
    bar.setAttribute('aria-label',label.firstChild.textContent.trim());
    label.after(bar);
    field.hidden=true;
    const sync=()=>{
        for (const item of bar.children) {
            item.setAttribute('aria-pressed',String(item.value===field.value));
            item.disabled=field.disabled || field.options[item.dataset.option].disabled;
        }
    };
    for (const option of field.options) {
        const item=make('button','',option.textContent.trim());
        item.type='button';
        item.value=option.value;
        item.dataset.option=option.index;
        item.onclick=()=>{
            if (field.value===item.value) return;
            field.value=item.value;
            field.dispatchEvent(new Event('change',{bubbles:true}));
        };
        bar.append(item);
    }
    field.addEventListener('change',sync);
    new MutationObserver(sync).observe($('addDialog'),{attributes:true,attributeFilter:['open']});
    sync();
}
for (const role of ['artist','lyricist','composer']) {
    const field=form.elements.namedItem(role);
    const picker=field.nextElementSibling;
    if (!picker?.querySelector('select')) continue;
    const wrapper=make('div','name-lookup');
    const toggle=make('button','',uiText('desk.lookup'));
    toggle.type='button';
    wrapper.dataset.transient='';
    const row=make('div','credit-field');
    const label=field.closest('label');
    label.before(row);
    row.append(label,wrapper);
    wrapper.append(toggle,picker);
    const expand=open=>{
        picker.hidden=!open;
        toggle.setAttribute('aria-expanded',String(open));
        if (open) picker.querySelector('input').focus();
    };
    toggle.onclick=()=>expand(picker.hidden);
    picker.querySelector('select').addEventListener('change',()=>{expand(false);field.focus();});
    $('addDialog').addEventListener('close',()=>expand(false));
    expand(false);
}
