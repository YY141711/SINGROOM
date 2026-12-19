import { t as uiText } from './i18n.js';
// SPDX-License-Identifier: GPL-3.0-only
import { $, db, api, toast } from './shared.js';
let standbySettings = {};
export function assetSettings() {
    return { standbyVideos: structuredClone(standbySettings) };
}
export async function refreshAssets(reset = true) {
    if (reset) standbySettings = structuredClone(db.settings.standbyVideos || {});
    const d = await api('/api/assets'),
        old = $('assetCategory').value;
    $('assetCategory').innerHTML = d.categories
        .map((c) => {
            const o = document.createElement('option');
            o.value = c.name;
            o.textContent = c.name + '（' + c.count + uiText('assets-ui.e55a4ca1506f');
            return o.outerHTML;
        })
        .join('');
    if (d.categories.some((c) => c.name === old)) $('assetCategory').value = old;
    $('assetStatus').textContent =
        uiText('assets-ui.94fb12cbdf1e') + d.standby + uiText('assets-ui.1b9fc89b2b53');
    await renderStandby();
}
$('assetKind').onchange = () => {
    $('assetCategoryLabel').hidden = $('assetKind').value !== 'background';
};
$('assetUpload').onclick = async () => {
    const button = $('assetUpload'),
        files = [...$('assetFiles').files];
    if (!files.length) return toast(uiText('assets-ui.b995590697d1'));
    button.disabled = true;
    try {
        for (const [i, file] of files.entries()) {
            $('assetStatus').textContent =
                i + 1 + ' / ' + files.length + '：' + file.name + uiText('assets-ui.e02d0e7c7ee6');
            const q = new URLSearchParams({
                kind: $('assetKind').value,
                category: $('assetCategory').value,
                name: file.name,
            });
            await api('/api/assets/upload?' + q, { method: 'POST', body: file });
        }
        $('assetFiles').value = '';
        await refreshAssets(false);
        toast(uiText('assets-ui.ecf540c30761'));
    } catch (e) {
        $('assetStatus').textContent = e.message;
        toast(e.message);
    } finally {
        button.disabled = false;
    }
};

async function renderStandby() {
    const clips = await api('/api/standby-videos'),
        root = $('standbyAssetList');
    for (const video of root.querySelectorAll('video')) video.pause();
    root.replaceChildren();
    for (const clip of clips) {
        const item = document.createElement('div');
        item.className = 'standby-asset';
        const setting = { enabled: true, volume: 1, ...standbySettings[clip.url] };
        const use = document.createElement('label'),
            check = document.createElement('input');
        check.type = 'checkbox';
        check.checked = setting.enabled !== false;
        check.onchange = () => {
            setting.enabled = check.checked;
            standbySettings[clip.url] = setting;
        };
        use.append(check, document.createTextNode(uiText('assets-ui.50a40ab97c0d') + clip.name));
        const preview = document.createElement('video');
        preview.controls = true;
        preview.preload = 'metadata';
        preview.src = clip.url;
        preview.volume = setting.volume ?? 1;
        const label = document.createElement('label');
        label.textContent = uiText('assets-ui.c23351c40088');
        const volume = document.createElement('input');
        volume.type = 'range';
        volume.min = 0;
        volume.max = 100;
        volume.value = Math.round((setting.volume ?? 1) * 100);
        const output = document.createElement('output');
        output.textContent = volume.value + '%';
        volume.oninput = () => {
            setting.volume = Number(volume.value) / 100;
            standbySettings[clip.url] = setting;
            preview.volume = setting.volume;
            output.textContent = volume.value + '%';
        };
        label.append(volume, output);
        item.append(use, preview, label);
        root.append(item);
    }
    if (!clips.length) root.textContent = uiText('assets-ui.86beea425f5e');
}
$('settingsDialog').addEventListener('close', () => {
    for (const video of $('standbyAssetList').querySelectorAll('video')) video.pause();
});
