import { t as uiText } from './i18n.js';
import { dialogChanged, watchDialog } from './dialog-dirty.js';
// SPDX-License-Identifier: GPL-3.0-only
import { $ } from './shared.js';
let resolveConfirm;
export function confirmMenu(text, summary = '') {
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
    $('menuConfirm').showModal();
    return new Promise((resolve) => {
        resolveConfirm = resolve;
    });
}
$('menuConfirmYes').onclick = () => {
    const resolve = resolveConfirm;
    resolveConfirm = null;
    $('menuConfirm').close();
    resolve?.(true);
};
$('menuConfirm').addEventListener('close', () => {
    resolveConfirm?.(false);
    resolveConfirm = null;
});
async function requestClose(d) {
    if (
        ['settingsDialog', 'usersDialog', 'addDialog', 'timelineDialog'].includes(d.id) &&
        dialogChanged(d) &&
        !(await confirmMenu(
            d.id === 'timelineDialog'
                ? uiText('menu-ui.28f03e415c91')
                : d.id === 'addDialog'
                  ? uiText('menu-ui.bfb54cff7860')
                  : uiText('menu-ui.d4bb301c5deb'),
        ))
    )
        return;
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
