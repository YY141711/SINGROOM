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
function activate(selected) {
    for (const [index, group] of groups.entries()) {
        group.hidden = group !== selected;
        group.open = true;
        nav.children[index].setAttribute('aria-current', group === selected ? 'page' : 'false');
    }
    root.scrollTop = 0;
    if (selected.contains(document.getElementById('cacheItems'))) refreshCache();
}
for (const group of groups) {
    const summary = group.querySelector('summary');
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = summary.textContent;
    button.onclick = () => activate(group);
    nav.append(button);
    summary.addEventListener('click', (event) => event.preventDefault());
    summary.tabIndex = -1;
    content.append(group);
}
if (groups.length) activate(groups[0]);
root.addEventListener(
    'invalid',
    (event) => {
        const group = event.target.closest('.settings-section');
        if (groups.includes(group)) activate(group);
    },
    true,
);
