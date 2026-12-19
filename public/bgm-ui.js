import { t as uiText } from './i18n.js';
// SPDX-License-Identifier: GPL-3.0-only
import { $, db, api, toast } from './shared.js';
import { mountMediaControls } from './media-controls.js';
import { bgmTracks } from './performance-model.js';
let selected = { standby: [], result: [] },
    pending = { standby: [], result: [] };
function render(kind) {
    const root = $(kind + 'BgmList');
    for (const audio of root.querySelectorAll('audio')) audio.pause();
    root.replaceChildren();
    for (const [index, track] of selected[kind].entries()) {
        const row = document.createElement('div');
        row.className = 'bgm-item';
        const name = document.createElement('span');
        name.textContent = track.name;
        const audio = document.createElement('audio');
        audio.preload = 'none';
        audio.src = track.url;
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = uiText('bgm-ui.ccdebb93f7f9');
        remove.onclick = () => {
            audio.pause();
            selected[kind].splice(index, 1);
            render(kind);
        };
        const label = document.createElement('label');
        label.textContent = uiText('bgm-ui.c23351c40088');
        const volume = document.createElement('input');
        volume.type = 'range';
        volume.min = 0;
        volume.max = 100;
        volume.value = Math.round((track.volume ?? 1) * 100);
        const value = document.createElement('output');
        value.textContent = volume.value + '%';
        volume.oninput = () => {
            track.volume = Number(volume.value) / 100;
            audio.volume = track.volume;
            value.textContent = volume.value + '%';
        };
        audio.volume = track.volume ?? 1;
        label.append(volume, value);
        row.append(name, audio, label, remove);
        mountMediaControls(audio);
        root.append(row);
    }
    pending[kind].forEach((file, index) => {
        const row = document.createElement('div');
        row.className = 'bgm-item';
        const name = document.createElement('span');
        name.textContent = uiText('bgm-ui.4a2c022a0507') + file.name;
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = uiText('bgm-ui.d16d092da7ef');
        remove.onclick = () => {
            pending[kind].splice(index, 1);
            $(kind + 'BgmFile').value = '';
            render(kind);
        };
        row.append(name, remove);
        root.append(row);
    });
    if (!root.children.length) {
        const empty = document.createElement('p');
        empty.className = 'empty';
        empty.textContent = uiText('bgm-ui.46e5645897c1');
        root.append(empty);
    }
}
export function openBgmSettings() {
    for (const kind of ['standby', 'result']) {
        selected[kind] = bgmTracks(db.settings, kind);
        pending[kind] = [];
        $(kind + 'BgmFile').value = '';
        render(kind);
    }
}
const uploaded = new WeakMap();
export function bgmValues(source = selected) {
    const result = {};
    for (const kind of ['standby', 'result']) {
        const tracks = source[kind];
        if (kind === 'standby') result.standbyBgms = tracks;
        result[kind + 'Bgm'] = tracks[0]?.url || '';
        result[kind + 'BgmName'] = tracks[0]?.name || '';
        result[kind + 'TrackVolume'] = tracks[0]?.volume ?? 1;
    }
    return structuredClone(result);
}
export async function saveBgmSettings() {
    const source = structuredClone(selected);
    for (const kind of ['standby', 'result']) {
        const tracks = source[kind];
        for (const file of pending[kind]) {
            const { url } = uploaded.get(file) || await api('/api/upload?name=' + encodeURIComponent(file.name), {
                method: 'POST',
                body: file,
            });
            uploaded.set(file, { url });
            if (kind === 'result') tracks.length = 0;
            tracks.push({ url, name: file.name, volume: 1 });
        }
    }
    return bgmValues(source);
}
for (const kind of ['standby', 'result']) {
    $(kind + 'BgmFile').onchange = () => {
        const files = [...$(kind + 'BgmFile').files];
        if (kind === 'standby') pending[kind].push(...files);
        else pending[kind] = files.slice(0, 1);
        render(kind);
    };
    $(kind + 'BgmClear').onclick = () => {
        selected[kind] = [];
        pending[kind] = [];
        $(kind + 'BgmFile').value = '';
        render(kind);
    };
}
$('settingsDialog').addEventListener('close', () => {
    for (const kind of ['standby', 'result'])
        for (const audio of $(kind + 'BgmList').querySelectorAll('audio')) audio.pause();
});
