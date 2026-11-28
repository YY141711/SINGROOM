// SPDX-License-Identifier: GPL-3.0-only
import { t } from './i18n.js';
import { toast } from './shared.js';
const input = document.getElementById('updateZip');
const label = input.closest('label');
label.classList.add('update-drop-zone');
const hint = document.createElement('strong');
hint.textContent = t('update.drop');
label.prepend(hint);
input.classList.add('drop-file-input');
input.tabIndex = -1;
label.setAttribute('role', 'button');
const name = document.createElement('span');
name.className = 'drop-file-name';
label.append(name);
input.addEventListener('change', () => {
    name.textContent = input.files[0]?.name || '';
});
label.tabIndex = 0;
label.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        input.click();
    }
});
for (const type of ['dragenter', 'dragover'])
    label.addEventListener(type, (event) => {
        event.preventDefault();
        label.classList.toggle('drag-over', !input.disabled);
    });
for (const type of ['dragleave', 'drop'])
    label.addEventListener(type, () => label.classList.remove('drag-over'));
label.addEventListener('drop', (event) => {
    event.preventDefault();
    if (input.disabled) return;
    const files = event.dataTransfer?.files;
    if (files?.length !== 1 || !/\.zip$/i.test(files[0].name))
        return toast(t('update.drop.invalid'));
    const transfer = new DataTransfer();
    transfer.items.add(files[0]);
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
});
