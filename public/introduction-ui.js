import { t as uiText } from './i18n.js';
// SPDX-License-Identifier: GPL-3.0-only
import { $, api, db, change, toast } from './shared.js';
import { introductionKind, WALKTHROUGH, RELEASE_NOTES } from './introduction-model.js';
let version,
    dialog,
    index = 0,
    items = [],
    automatic = false,
    kind;
let updatedFrom = null;
function render() {
    dialog.querySelector('h2').textContent =
        kind === 'walkthrough'
            ? uiText('introduction-ui.7906740fe603')
            : automatic && updatedFrom ? uiText('update.doneTitle', { 0: version })
                : 'v' + version + uiText('introduction-ui.5cabc901cfd3');
    dialog.classList.toggle('release-dialog', kind === 'release');
    const list = dialog.querySelector('.release-summary');
    list.hidden = kind !== 'release';
    const stepElements = ['.intro-step', 'h3', '.intro-text'];
    for (const selector of stepElements) dialog.querySelector(selector).hidden = kind === 'release';
    if (kind === 'release') {
        const previousIndex = items.findIndex(item => item[2] === updatedFrom);
        const notes = previousIndex > 0 ? items.slice(0, previousIndex) :
            items.filter(item => item[2] === version);
        list.replaceChildren(...notes.map(([title, description]) => {
            const row = document.createElement('section');
            const heading = document.createElement('h3');
            const body = document.createElement('p');
            heading.textContent = title;
            body.textContent = description;
            row.append(heading, body);
            return row;
        }));
        dialog.querySelector('[data-intro=back]').hidden = true;
        dialog.querySelector('[data-intro=next]').hidden = true;
        dialog.querySelector('[data-intro=skip]').hidden = true;
        const close = dialog.querySelector('[data-intro=dismiss]');
        close.hidden = false;
        close.textContent = uiText('introduction-ui.f6c244f98893');
        return;
    }
    dialog.querySelector('[data-intro=back]').hidden = false;
    dialog.querySelector('[data-intro=next]').hidden = false;
    dialog.querySelector('.intro-step').textContent = index + 1 + ' / ' + items.length;
    dialog.querySelector('h3').textContent = items[index][0];
    dialog.querySelector('.intro-text').textContent = items[index][1];
    dialog.querySelector('[data-intro=back]').disabled = index === 0;
    dialog.querySelector('[data-intro=next]').textContent =
        index === items.length - 1
            ? uiText('introduction-ui.f6c244f98893')
            : uiText('introduction-ui.68d6e00e0b30');
    dialog.querySelector('[data-intro=skip]').hidden = kind !== 'walkthrough';
    dialog.querySelector('[data-intro=dismiss]').hidden = kind === 'walkthrough';
}
function show(mode, auto = false) {
    if (dialog?.open) return;
    kind = mode;
    automatic = auto;
    items = mode === 'walkthrough' ? WALKTHROUGH : RELEASE_NOTES;
    index = 0;
    if (!dialog) {
        dialog = document.createElement('dialog');
        dialog.className = 'intro-dialog';
        dialog.innerHTML = uiText('introduction-ui.82c818f35a86');
        const summary = document.createElement('div');
        summary.className = 'release-summary';
        dialog.querySelector('.intro-text').after(summary);
        document.body.append(dialog);
        dialog.onclick = (e) => {
            const action = e.target.closest('[data-intro]')?.dataset.intro;
            if (
                action === 'dismiss' ||
                action === 'skip' ||
                (action === 'next' && index === items.length - 1)
            )
                dialog.close();
            else if (action === 'next') {
                index++;
                render();
            } else if (action === 'back' && index > 0) {
                index--;
                render();
            }
        };
        dialog.addEventListener('close', () => {
            if (automatic) {
                automatic = false;
                change('settings', {
                    settings: { firstRunPending: false, seenReleaseVersion: version },
                }).catch((e) => toast(uiText('introduction-ui.04a9e7c93129') + e.message));
            }
        });
    }
    render();
    dialog.showModal();
}
export async function startIntroduction() {
    version = (await api('/api/version')).version;
    updatedFrom = db.settings.seenReleaseVersion || null;
    $('showWalkthrough').onclick = () => show('walkthrough');
    $('showReleaseNotes').onclick = () => show('release');
    const workspace = new URLSearchParams(location.search).get('touch');
    if (workspace) {
        if (workspace === 'studio' && updatedFrom && updatedFrom !== version)
            show('release', true);
        return;
    }
    const mode = introductionKind(db.settings, version);
    if (mode) show(mode, true);
}
