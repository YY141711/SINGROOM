import { t as uiText } from './i18n.js';
// SPDX-License-Identifier: GPL-3.0-only
function organize(root, initial) {
    let group = null;
    for (const node of [...root.children]) {
        if (
            node.id === 'addError' ||
            node.id === 'editMaintenance' ||
            node.tagName === 'H2' ||
            node.classList.contains('menu-back') ||
            node.classList.contains('section-label') ||
            node.classList.contains('dialog-actions')
        ) {
            group = null;
            continue;
        }
        const heading =
            node.tagName === 'H3'
                ? node
                : node.matches('section')
                  ? node.querySelector('h3')
                  : null;
        if (heading || !group) {
            group = document.createElement('details');
            group.className = 'settings-section';
            const summary = document.createElement('summary');
            summary.textContent = heading?.textContent || initial;
            group.append(summary);
            root.insertBefore(group, node);
            if (summary.textContent === initial) group.open = true;
        }
        if (node.tagName === 'H3') node.remove();
        else group.append(node);
    }
    root.addEventListener(
        'invalid',
        (e) => {
            for (let n = e.target.parentElement; n && n !== root; n = n.parentElement)
                if (n.tagName === 'DETAILS') n.open = true;
        },
        true,
    );
}
const languageHeading = document.createElement('h3');
languageHeading.textContent = uiText('settings.language');
const languageLabel = document.createElement('label');
languageLabel.textContent = uiText('settings.language.note');
const languageSelect = document.createElement('select');
languageSelect.id = 'displayLanguage';
languageSelect.append(new Option('日本語', 'ja'), new Option('English', 'en'));
languageLabel.append(languageSelect);
const actions = document.querySelector('#settingsDialog > .dialog-actions');
actions.before(languageHeading, languageLabel);
fetch('/api/languages')
    .then((response) => response.json())
    .then((data) => {
        for (const item of data.items || [])
            if (![...languageSelect.options].some((option) => option.value === item.code))
                languageSelect.add(new Option(item.name, item.code));
    })
    .catch(() => {});
organize(document.getElementById('songForm'), uiText('sections.3b891d9a452a'));
organize(document.getElementById('settingsDialog'), uiText('sections.a429fa823b15'));
for (const section of document.querySelectorAll('#settingsDialog > .settings-section'))
    section.open = true;
const result = document.getElementById('resultSeconds').closest('label'),
    bgm = document.getElementById('standbyBgmFile').closest('.settings-section');
bgm?.append(result);
bgm?.append(document.getElementById('resultGrouping').closest('label'));

const micGroup = document.querySelector('#settingsDialog .settings-section');
for (const id of ['micAccess', 'output', 'gate', 'volume']) {
    const el = document.getElementById(id);
    micGroup.append(el.closest('label') || el);
}

// Keep file/source metadata with its operation, preserving all IDs and listeners.
const editGroups = [...document.querySelectorAll('#songForm > .settings-section')];
const sourceGroup = document.getElementById('songFile').closest('.settings-section');
for (const id of ['durationManual', 'songDuration', 'fetchMediaInfo', 'mediaInfoStatus']) {
    const el = document.getElementById(id);
    sourceGroup?.append(el.closest('label') || el);
}
const scoreGroup = document.getElementById('scoreFile').closest('.settings-section');
for (const id of ['guideVocalFile', 'removeGuideVocal']) {
    const el = document.getElementById(id);
    scoreGroup?.append(el.closest('label') || el);
}

const setupSummary = document.getElementById('setupStorageSummary');
if (setupSummary) {
    const group = setupSummary.closest('.settings-section');
    group?.querySelector('summary')?.after(setupSummary);
}
