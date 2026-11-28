import { t as uiText } from './i18n.js';
// SPDX-License-Identifier: GPL-3.0-only
import { $, api, toast } from './shared.js';
import { confirmMenu } from './menu-ui.js';
export async function refreshCache() {
    try {
        const data = await api('/api/system/cache');
        $('cacheItems').replaceChildren();
        for (const item of data.items) {
            const row = document.createElement('div');
            row.className = 'row';
            const label = document.createElement('span');
            label.textContent =
                item.label +
                ' · ' +
                (item.bytes / 1024 ** 2).toFixed(1) +
                ' MB' +
                (item.warning ? ' · ' + item.warning : '');
            const button = document.createElement('button');
            button.textContent = uiText('cache-ui.e9653dc3edcb');
            button.disabled = data.busy || Boolean(item.warning) || !item.files;
            button.onclick = async () => {
                if (!(await confirmMenu(item.label + uiText('cache-ui.8b12320bf5a0')))) return;
                button.disabled = true;
                try {
                    await api('/api/system/cache', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ kind: item.kind }),
                    });
                    toast(uiText('cache-ui.a0365b0fe3b0'));
                } catch (e) {
                    toast(e.message);
                }
                await refreshCache();
            };
            row.append(label, button);
            $('cacheItems').append(row);
        }
        $('cacheStatus').textContent = data.busy
            ? uiText('cache-ui.6b1b51cae81a')
            : uiText('cache-ui.8a324f23b194');
    } catch (e) {
        $('cacheStatus').textContent = e.message;
    }
}
$('cacheRefresh').onclick = refreshCache;
