import { t as uiText } from './i18n.js';
import { dialogChanged, watchDialog } from './dialog-dirty.js';
// SPDX-License-Identifier: GPL-3.0-only
import { $ } from './shared.js';
let resolveConfirm;
export function confirmMenu(text, summary = '', options = null) {
    if ($('menuConfirm').open) return Promise.resolve(false);
    let size = $('menuConfirmSummary');
    if (!size) {
        size = document.createElement('strong');
        size.id = 'menuConfirmSummary';
        $('menuConfirmText').before(size);
    }
    size.textContent = summary;
    size.hidden = !summary;
    $('menuConfirmText').textContent = text;
    $('menuConfirmSave').hidden = !options;
    $('menuConfirmSave').textContent = options?.save || uiText('menu.saveClose');
    const yes = $('menuConfirmYes');
    yes.textContent = options ? uiText('menu.discard') : uiText('html.a5630d0b327e');
    yes.className = options ? '' : 'primary';
    $('menuConfirm').showModal();
    return new Promise((resolve) => {
        resolveConfirm = resolve;
    });
}
function complete(value) {
    const resolve = resolveConfirm;
    resolveConfirm = null;
    $('menuConfirm').close();
    resolve?.(value);
}
$('menuConfirmYes').onclick = () => complete(true);
$('menuConfirmSave').onclick = () => complete('save');
$('menuConfirm').addEventListener('close', () => {
    resolveConfirm?.(false);
    resolveConfirm = null;
});
export async function requestClose(d) {
    const save = {
        addDialog: () => $('songForm').requestSubmit(),
        settingsDialog: () => $('saveSettings').click(),
        timelineDialog: () => $('timelineApply').click(),
    }[d.id];
    if (save && dialogChanged(d)) {
        const choice = await confirmMenu(uiText('menu.unsaved'), '', {
            save: uiText(d.id === 'timelineDialog' ? 'menu.applyClose' : 'menu.saveClose'),
        });
        if (choice === 'save') {
            save();
            return;
        }
        if (!choice) return;
    }
    // Let existing preview/editor cancellation handlers release audio and jobs.
    const event = new Event('cancel', { cancelable: true });
    d.dispatchEvent(event);
    if (!event.defaultPrevented) d.close();
}
for (const d of document.querySelectorAll('dialog')) {
    watchDialog(d);
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'menu-back';
    back.textContent = uiText('menu-ui.710f93df3100');
    back.onclick = () => requestClose(d);
    if (d.id === 'timelineSyncDialog') {
        const header = document.createElement('div');
        header.className = 'alignment-heading';
        header.append(back, $('alignmentTitle'));
        d.prepend(header);
    } else d.prepend(back);
    d.addEventListener('click', (e) => {
        if (e.target !== d) return;
        const r = d.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
            requestClose(d);
    });
    if (['settingsDialog', 'usersDialog', 'addDialog', 'timelineDialog'].includes(d.id))
        d.addEventListener('cancel', (e) => {
            if ((e.target && e.target !== d) || !e.isTrusted) return;
            e.preventDefault();
            requestClose(d);
        });
}
document.addEventListener(
    'click',
    (e) => {
        const b = e.target.closest('[data-close]');
        if (!b) return;
        const d = $(b.dataset.close);
        if (d) {
            e.preventDefault();
            e.stopImmediatePropagation();
            requestClose(d);
        }
    },
    true,
);
