import { t as uiText } from './i18n.js';
// SPDX-License-Identifier: GPL-3.0-only
import { $ } from './shared.js';
import { mediaName } from './editor-media.js';
const selectors = [
    ['songFile', uiText('file-choices.1fbb55c11dfd')],
    ['visualFile', uiText('file-choices.d6b92663d433')],
    ['analysisFile', uiText('file-choices.04e16d3a3c47')],
    ['vocalSourceFile', uiText('file-choices.5618393fdaa6')],
    ['guideVocalFile', uiText('file-choices.505f7d4fd61c')],
    ['scoreFile', uiText('file-choices.a16b3d44abdc')],
];
const items = new Map();
for (const [id, label] of selectors) {
    const input = $(id);
    if (!input) continue;
    input.classList.add('managed-file-input');
    const wrapper = document.createElement('span'),
        status = document.createElement('span'),
        button = document.createElement('button');
    wrapper.className = 'file-choice';
    status.className = 'file-choice-status';
    button.type = 'button';
    button.textContent = label + uiText('file-choices.810c7faea6cc');
    button.onclick = () => input.click();
    wrapper.append(status, button);
    input.after(wrapper);
    const item = { input, status, reference: null };
    const render = () => {
        status.textContent = input.files[0]
            ? uiText('file-choices.0668c395d676') + input.files[0].name
            : item.reference?.url
              ? uiText('file-choices.9615187690d1') +
                mediaName(item.reference) +
                uiText('file-choices.d13f961a7388')
              : uiText('file-choices.8c8ae87cb98c');
    };
    input.addEventListener('change', render);
    input.addEventListener('input', render);
    items.set(id, {
        ...item,
        render: (update) => {
            item.reference = update;
            render();
        },
    });
}
export function showFileChoices(song) {
    const refs = {
        songFile: song?.type === 'file' ? song : null,
        visualFile: song?.visual?.type === 'file' ? song.visual : null,
        analysisFile: song?.analysisSource,
        vocalSourceFile: song?.vocalAnalysisSource,
        guideVocalFile: song?.guideVocal,
        scoreFile: song?.scoreSource,
    };
    for (const [id, item] of items) item.render(refs[id]);
}
export function showGeneratedGuide(url) {
    items.get('guideVocalFile')?.render({ url, name: uiText('file-choices.7fa96dff4eb7') });
}
