// SPDX-License-Identifier: GPL-3.0-only
import { normalizeWindowFont, windowFontFamily } from './window-font.js';
import { mountMediaControls } from './media-controls.js';
import { controlIcon } from './control-icons.js';
import { t as uiText } from './i18n.js';
import { scoringPolicy } from './scoring-policy.js';
import { configureStagePreview, receiveTimelinePreview } from './timeline-stage-preview.js';
import { markSVG } from './technique-marks.js';
import { changedSettings, conflictingSettings, keepRemote } from './studio-changes.js';
import { bgmValues, openBgmSettings, saveBgmSettings } from './bgm-ui.js';
import './setup-ui.js';
import './update-ui.js';
import './cache-ui.js';
import { confirmMenu } from './menu-ui.js';
import './genre-settings.js';
import './sections.js';
import './settings-sidebar.js';
import './editor-workspace.js';
import { startIntroduction } from './introduction-ui.js';
import { setupLeakCalibration } from './leak-calibration-ui.js';
import { refreshAssets, assetSettings } from './assets-ui.js';
import { $, db, api, change, reload, toast, channel } from './shared.js';
import { esc, parseCaptions } from './model.js';
import { openEditor } from './editor.js';
import { Player } from './player.js';

for (const [id, icon] of [
    ['openTouch', 'open'], ['roomButton', 'connect'], ['full', 'display'],
    ['settings', 'settings'], ['displayStop', 'stop'],
]) {
    $(id).insertAdjacentHTML('afterbegin', controlIcon(icon));
}
const params = new URLSearchParams(location.search);
const workspace = params.get('touch');
const touch = workspace === 'studio' || workspace === 'editor';
document.body.dataset.workspace = touch ? 'tools' : 'display';
for (const media of document.querySelectorAll('audio[controls],video[controls]')) {
    if (media.id !== 'timelineAudio') mountMediaControls(media);
}

const player = touch ? null : new Player(state => {
    $('displayStop').disabled = state.phase === 'idle';
    channel.postMessage({ type: 'state', state });
});
setupLeakCalibration(player);
window.addEventListener('unhandledrejection', event => {
    toast(event.reason?.message || String(event.reason));
    event.preventDefault();
});

let commandChain = Promise.resolve();
function executeCommand(cmd, value) {
    if (!['mix', 'playbackEnvironment'].includes(cmd))
        return player.command(cmd, value).catch((e) => toast(e.message));
    commandChain = commandChain
        .then(() => player.command(cmd, value))
        .catch((e) => toast(e.message));
    return commandChain;
}

if (player) {
    const heartbeat = () => api('/api/heartbeat', { method: 'POST' }).catch(() => {});
    heartbeat();
    setInterval(heartbeat, 10000);
    configureStagePreview(() => player.phase === 'idle');
    $('displayStop').onclick = async () => {
        const current = player.serial;
        if (await confirmMenu(uiText('app.eaa594aa4a53'), player.song?.title || '')) {
            if (player.serial === current) await executeCommand('stop');
        }
    };
    $('stageResult').addEventListener('click', event => {
        if (event.target.closest('#resultHoldHint')) executeCommand('pause');
    });
}
channel.onmessage = async ({ data }) => {
    if (player) {
        if (data.type === 'preview') receiveTimelinePreview(data);
        if (data.type === 'notice') toast(data.message, false);
        if (data.type === 'command' && data.cmd === 'queue' && data.requestId) {
            // Acknowledgement means the reservation reached the queue, even if playback starts immediately.
            const accepted = player.enqueue(data.value, data.requestId);
            channel.postMessage({ type: 'reservationResult', requestId: data.requestId, accepted });
            if (accepted) player.next().catch(error => toast(error.message));
        } else if (data.type === 'command') {
            await executeCommand(data.cmd, data.value);
        }
        if (data.type === 'hello') player.publish();
    }
    if (data.type === 'refresh') {
        await reload();
        window.dispatchEvent(new Event('librarychange'));
    }
};

function applySettings() {
    const s = db.settings;
    if (player) player.refreshSettings().catch((e) => toast(e.message));
    const font = (s.lyricFont || 'Yu Gothic').replace(/["\\;]/g, '');
    document.documentElement.style.setProperty('--lyric-font', '"' + font + '",sans-serif');
    document.documentElement.style.setProperty('--lyric-color', s.lyricColor || '#ff0000');
    document.documentElement.style.setProperty('--lyric-size', (s.lyricSize || 3.5) + 'cqw');
}

$('openTouch').onclick = () => window.open('/?touch=1', 'singroom-touch', 'width=1100,height=800');
$('full').onclick = () => {
    document.body.classList.add('cinema-mode');
    $('exitCinema').hidden = false;
};
$('exitCinema').onclick = () => {
    document.body.classList.remove('cinema-mode');
    $('exitCinema').hidden = true;
};

let deviceRequest = 0;
let deviceValues = null;
const deviceFields = ['mic','mic1','mic2','mic3','output'];
const readDevices = () => deviceFields.map(id => $(id).value);
const hostAudio = ['localhost','127.0.0.1','[::1]'].includes(location.hostname) &&
    Boolean(navigator.mediaDevices?.enumerateDevices);
if (!hostAudio) {
    for (const id of [...deviceFields,'micAccess','micTestStart','micLatencyTestStart','leakTestStart']) {
        $(id).disabled = true;
        $(id).title = uiText('room.localAudio');
    }
    for (const id of ['mic','micTestStart','leakTestStart']) {
        const message = document.createElement('p');
        message.textContent = uiText('room.localAudio');
        $(id).closest('.settings-section').prepend(message);
    }
}

async function devices(keepSelection = false) {
    if (!hostAudio) return;
    if (!keepSelection) deviceValues = null;
    const request = ++deviceRequest;
    const list = await navigator.mediaDevices.enumerateDevices();
    if (request !== deviceRequest || !$('settingsDialog').open) return;
    const output = keepSelection ? $('output').value : db.settings.output || '';
    const values = keepSelection && $('mic').options.length
        ? ['mic', 'mic1', 'mic2', 'mic3'].map((id) => $(id).value)
        : db.settings.mics || [db.settings.mic || '', 'off', 'off', 'off'];
    for (const [i, id] of ['mic', 'mic1', 'mic2', 'mic3'].entries()) {
        const select = $(id);
        if (!select) continue;
        select.innerHTML =
            uiText('app.02ff1408b01a') +
            list
                .filter((d) => d.kind === 'audioinput' && d.deviceId)
                .map(
                    (d) =>
                        '<option value="' +
                        esc(d.deviceId) +
                        '">' +
                        esc(d.label || uiText('app.cc78bf47f340')) +
                        '</option>',
                )
                .join('');
        const wanted = values[i] ?? 'off';
        if (![...select.options].some((o) => o.value === wanted)) {
            const o = new Option(uiText('app.49375570c1a7'), wanted);
            select.add(o);
        }
        select.value = wanted;
    }
    $('output').innerHTML =
        uiText('app.8a4b9d39e4e1') +
        list
            .filter((d) => d.kind === 'audiooutput' && d.deviceId)
            .map(
                (d) =>
                    '<option value="' +
                    esc(d.deviceId) +
                    '">' +
                    esc(d.label || uiText('app.83d4a06ddba4')) +
                    '</option>',
            )
            .join('');
    if (output && ![...$('output').options].some((o) => o.value === output))
        $('output').add(new Option(uiText('app.49375570c1a7'), output));
    $('output').value = output;
    deviceValues ??= readDevices();
    $('leakMicIndex').dispatchEvent(new Event('devicesloaded'));
}
let studioBase, studioInitial;
$('settings').onclick = () => {
    studioBase = structuredClone(db.settings);
    deviceValues = null;
    openBgmSettings();
    $('resultGrouping').value = db.settings.resultGrouping || 'separate';
    $('otherGenreLast').checked = db.settings.otherGenreLast !== false;
    window.dispatchEvent(new Event('genresrefresh'));
    for (const kind of ['standby', 'result']) {
        $(kind + 'BgmFile').value = '';
        $('clear' + kind[0].toUpperCase() + kind.slice(1) + 'Bgm').checked = false;
    }
    for (const [k, def] of Object.entries({
        latency: 0,
        gate: 0.015,
        volume: 0.8,
        lyricSize: 3.5,
        resultSeconds: 30,
        bgmVolume: 0.25,
    }))
        $(k).value = db.settings[k] ?? def;
    $('scoring').checked = db.settings.scoring !== false;
    $('autoMicLatency').checked = db.settings.autoMicLatency === true;
    $('experimentalCenteredPitch').checked = db.settings.experimentalCenteredPitch === true;
    $('accompanimentLeakEnabled').checked = db.settings.accompanimentLeakEnabled === true;
    $('noiseSuppression').checked = db.settings.noiseSuppression === true;
    $('displayLanguage').value = db.settings.language || 'ja';
    $('echoCancellation').checked = db.settings.echoCancellation === true;
    $('octaveScoring').checked = db.settings.octaveScoring !== false;
    const policy = scoringPolicy(db.settings.scoringPolicy);
    for (const key of Object.keys(policy))
        $('score' + key[0].toUpperCase() + key.slice(1)).value = policy[key];
    $('echoEnabled').checked = db.settings.echoEnabled === true;
    for (const k of ['echoLevel', 'echoDelay']) $(k).value = db.settings[k] ?? 0.18;
    for (let i = 0; i < 4; i++)
        $('micLatency' + i).value = db.settings.micLatency?.[i] ?? db.settings.latency ?? 0;
    const font = db.settings.lyricFont || 'Yu Gothic';
    $('lyricFont').value = [...$('lyricFont').options].some((o) => o.value === font)
        ? font
        : 'custom';
    $('customFont').value = font;
    const windowFont = db.settings.windowFont || '';
    $('windowFont').value = [...$('windowFont').options].some((o) => o.value === windowFont)
        ? windowFont
        : 'custom';
    $('customWindowFont').value = windowFont;
    windowFontPreview();
    $('lyricColorCode').value = db.settings.lyricColor || '#ff0000';
    colorPreview();
    fontPreview();
    refreshAssets().catch((e) => toast(e.message));
    studioInitial = { ...readStudio(), ...bgmValues() };
    $('settingsDialog').showModal();
    devices().catch((e) => toast(e.message));
};
function fontPreview() {
    const font = $('lyricFont').value === 'custom' ? $('customFont').value : $('lyricFont').value;
    document.querySelector('.subtitle-preview').style.fontFamily =
        '"' + font.replace(/["\\;]/g, '') + '",sans-serif';
    document.querySelector('.subtitle-preview').style.fontSize =
        Number($('lyricSize').value) * 7 + 'px';
}
function selectedWindowFont() {
    return $('windowFont').value === 'custom' ? $('customWindowFont').value : $('windowFont').value;
}
function windowFontPreview() {
    $('customWindowFontField').hidden = $('windowFont').value !== 'custom';
    const family = windowFontFamily(selectedWindowFont());
    $('windowFontPreview').style.fontFamily =
        (family ? family + ', ' : '') + '"Noto Sans JP", "Yu Gothic UI", Meiryo, system-ui, sans-serif';
}
$('windowFont').onchange = windowFontPreview;
$('customWindowFont').oninput = windowFontPreview;
$('lyricFont').onchange = fontPreview;
$('detectFonts').onclick = async () => {
    const button = $('detectFonts');
    const status = $('fontStatus');
    button.disabled = true;
    try {
        const { items } = await api('/api/system/fonts');
        for (const id of ['lyricFont', 'windowFont']) {
            const select = $(id);
            const known = new Set([...select.options].map(option => option.value));
            for (const font of items) {
                if (!known.has(font)) select.add(new Option(font, font), select.options[select.length - 1]);
            }
        }
        status.textContent = uiText('font.count', { 0: items.length });
        fontPreview();
    } catch (error) {
        status.textContent = error.message;
    } finally {
        button.disabled = false;
    }
};
$('customFont').oninput = fontPreview;
$('lyricSize').oninput = fontPreview;
function colorPreview() {
    const c = $('lyricColorCode').value;
    if (CSS.supports('color', c)) $('sungPreview').style.color = c;
    if (/^#[0-9a-f]{6}$/i.test(c)) $('lyricColor').value = c;
}
$('lyricColor').oninput = () => {
    $('lyricColorCode').value = $('lyricColor').value;
    colorPreview();
};
$('lyricColorCode').oninput = colorPreview;
$('micAccess').onclick = async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    try {
        await devices(true);
    } finally {
        stream.getTracks().forEach((t) => t.stop());
    }
};
function readStudio() {
    let policy;
    try {
        policy = scoringPolicy(
            Object.fromEntries(
                ['perfect', 'great', 'good', 'ok', 'referenceConfidence'].map((key) => [
                    key,
                    Number($('score' + key[0].toUpperCase() + key.slice(1)).value),
                ]),
            ),
        );
    } catch {
        toast(uiText('precision.invalidPolicy'));
        return;
    }
    const color = $('lyricColorCode').value.trim();
    if (!CSS.supports('color', color)) return toast(uiText('app.fdc916ae0cdb'), false);
    const windowFont = normalizeWindowFont(selectedWindowFont());
    if (windowFont === null) return toast(uiText('font.invalid'), false);
    const currentDevices = readDevices();
    const mics = currentDevices.slice(0,4),
        enabled = mics.filter((id) => id !== 'off');
    if (deviceValues && new Set(enabled).size !== enabled.length) return toast(uiText('app.69d2c325e7df'));
    const settings = {
        scoringPolicy: policy,
        language: $('displayLanguage').value,
        windowFont,
        autoMicLatency: $('autoMicLatency').checked,
        experimentalCenteredPitch: $('experimentalCenteredPitch').checked,
        accompanimentLeakEnabled: $('accompanimentLeakEnabled').checked,
        octaveScoring: $('octaveScoring').checked,
        echoEnabled: $('echoEnabled').checked,
        echoLevel: Math.max(0, Math.min(0.5, Number($('echoLevel').value))),
        echoDelay: Math.max(0.08, Math.min(0.5, Number($('echoDelay').value))),
        otherGenreLast: $('otherGenreLast').checked,
        noiseSuppression: $('noiseSuppression').checked,
        echoCancellation: $('echoCancellation').checked,
        micLatency: [0, 1, 2, 3].map((i) =>
            Math.max(-500, Math.min(2000, Number($('micLatency' + i).value) || 0)),
        ),
        ...(deviceValues && mics.some((value,i) => value !== deviceValues[i]) ? {mics} : {}),
        ...(deviceValues && currentDevices[4] !== deviceValues[4] ? {output:currentDevices[4]} : {}),
        scoring: $('scoring').checked,
        lyricColor: color,
        lyricFont:
            $('lyricFont').value === 'custom'
                ? $('customFont').value || 'sans-serif'
                : $('lyricFont').value,
    };
    for (const [k, min, max] of [
        ['latency', -1000, 2000],
        ['gate', 0.001, 0.3],
        ['volume', 0, 1],
        ['lyricSize', 2, 8],
        ['resultSeconds', 1, 300],
        ['bgmVolume', 0, 1],
    ])
        settings[k] = Math.max(min, Math.min(max, Number($(k).value) || min));
    return { ...settings, ...assetSettings(), resultGrouping: $('resultGrouping').value };
}

function conflictLabel(key) {
    const labels = {
        scoringPolicy: 'studio.policy', micLatency: 'studio.latency', mics: 'studio.inputs',
        standbyBgms: 'studio.standby', resultBgm: 'studio.result', standbyVideos: 'studio.videos',
        windowFont: 'font.window',
    };
    if (labels[key]) return uiText(labels[key]);
    const id = { language: 'displayLanguage', lyricColor: 'lyricColorCode' }[key] || key;
    const label = $(id)?.closest('label');
    return [...(label?.childNodes || [])].filter(node => node.nodeType === 3)
        .map(node => node.textContent.trim()).join(' ').trim() || key;
}

function chooseSettings(keys) {
    const dialog = document.createElement('dialog');
    dialog.className = 'studio-conflict';
    dialog.setAttribute('aria-labelledby', 'studioConflictTitle');
    const title = document.createElement('h2');
    title.id = 'studioConflictTitle';
    title.textContent = uiText('studio.conflict');
    const fields = document.createElement('p');
    fields.textContent = keys.map(conflictLabel).join(' / ');
    const help = document.createElement('p');
    help.textContent = uiText('studio.resolve');
    dialog.append(title, fields, help);
    for (const choice of ['cancel', 'remote', 'mine']) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.choice = choice;
        button.textContent = uiText('studio.' + choice);
        button.onclick = () => dialog.close(choice);
        dialog.append(button);
    }
    document.body.append(dialog);
    return new Promise(resolve => {
        dialog.onclose = () => {
            dialog.remove();
            resolve(dialog.returnValue);
        };
        dialog.showModal();
    });
}

$('saveSettings').onclick = async () => {
    const values = readStudio();
    if (!values) return;
    const dialog = $('settingsDialog');
    const saveButton = $('saveSettings');
    if (dialog.inert) return;
    const label = saveButton.textContent;
    saveButton.textContent = uiText('studio.saving');
    dialog.inert = true;
    const preventClose = event => event.preventDefault();
    dialog.addEventListener('cancel', preventClose, true);
    try {
        let settings = changedSettings(studioInitial, { ...values, ...await saveBgmSettings() });
        const latest = (await api('/api/library?fields=settings')).settings;
        const conflicts = conflictingSettings(studioBase, latest, settings);
        if (conflicts.length) {
            const choice = await chooseSettings(conflicts);
            if (choice === 'remote') settings = keepRemote(settings, conflicts);
            else if (choice !== 'mine') return;
        }
        const expectedSettings = Object.fromEntries(Object.keys(settings).map(k => [k, latest[k]]));
        if (Object.keys(settings).length) await change('settings', { settings, expectedSettings });
        else await reload();
        dialog.close();
        toast(uiText('app.e13eb5d07855'));
    } catch (error) {
        toast(error.message, false);
    } finally {
        dialog.inert = false;
        saveButton.textContent = label;
        dialog.removeEventListener('cancel', preventClose, true);
        if (dialog.open) saveButton.focus();
    }
};
$('clearHistory').onclick = async () => {
    if (confirm(uiText('app.5e090f2cb317'))) {
        await change('clearHistory');
        toast(uiText('app.05e5a656ba04'));
    }
};

let readingMigration = false;
async function migrateReadings() {
    if (touch || readingMigration) return;
    readingMigration = true;
    for (const song of [...db.songs]) {
        try {
            const needsReading = !song.titleReading || (!song.artistReading && song.artist),
                cues = song.cues || parseCaptions(song.lyricText),
                needsRuby = cues.some((c) => !c.ruby && !c.readingManual);
            if (!needsReading && !needsRuby) continue;
            let updates = {};
            if (needsReading) {
                const r = await api(
                    '/api/readings?title=' +
                        encodeURIComponent(song.title) +
                        '&artist=' +
                        encodeURIComponent(song.artist || ''),
                );
                updates = {
                    titleReading: song.titleReading || r.titleReading,
                    artistReading: song.artistReading || r.artistReading,
                };
            }
            if (needsRuby) {
                const annotations = await api('/api/ruby', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ texts: cues.map((c) => c.rubySource || c.text) }),
                });
                updates.cues = cues.map((c, i) =>
                    c.ruby || c.readingManual
                        ? c
                        : { ...c, ...annotations[i], rubySource: c.rubySource || c.text },
                );
            }
            const latest = db.songs.find((s) => s.id === song.id);
            if (latest) await change('song', { song: { ...latest, ...updates } });
        } catch (e) {
            toast(uiText('app.fbf3401c70f1') + e.message);
            break;
        }
    }
}

$('addGenre').onclick = async () => {
    await change('addGenre', { name: $('newGenre').value });
    $('newGenre').value = '';
    toast(uiText('app.c4b1afc1ae4b'));
};

if (!touch) {
    document.addEventListener('pointerdown', () => {
        player.ctx?.resume().catch(() => {});
        if (player.bgmGesture && ['idle', 'results'].includes(player.phase)) {
            player.bgmGesture = false;
            player.playBgm(player.phase === 'idle' ? 'standby' : 'result');
        }
    });
}

for (const [id, type] of [
    ['scoop', 'scoop'],
    ['turn', 'turn'],
    ['vibrato', 'vibrato'],
    ['fall', 'fall'],
])
    $(id).parentElement.insertAdjacentHTML('afterbegin', markSVG(type));


$('roomButton').onclick = async () => {
    try {
        const d = await api('/api/room');
        const root = $('roomLinks');
        if (!d.links.length) {
            root.innerHTML = uiText('users-ui.54ec7eeb6a1d');
        } else {
            root.innerHTML =
                uiText('users-ui.55cf9d45c119') +
                d.links
                    .map(
                        (x, i) =>
                            '<option value="' +
                            i +
                            '">' +
                            esc(x.ip || x.url.split('#')[0]) +
                            (x.global ? uiText('users-ui.708396d36dfb') : '') +
                            '</option>',
                    )
                    .join('') +
                '</select></label><p id="roomWarning" class="warning"></p>';
            const select = $('roomAddressSelector'),
                update = () => {
                    const x = d.links[Number(select.value)];
                    $('roomQr').src = x.qr;
                    $('roomUrl').href = x.url;
                    $('roomWarning').textContent = x.global ? uiText('users-ui.4c74acc02993') : '';
                };
            select.onchange = update;
            update();
        }
        $('roomDialog').showModal();
    } catch (e) {
        toast(e.message);
    }
};


window.addEventListener('librarychange', applySettings);
applySettings();
migrateReadings();
startIntroduction().catch(error => toast(error.message));

if (touch) {
    const back = () => location.replace('/?touch=1');
    const settings = $('settingsDialog');
    const editor = $('addDialog');
    if (workspace === 'studio') {
        settings.addEventListener('close', back, { once: true });
        $('settings').click();
    } else {
        const song = params.get('tool') === 'edit'
            ? db.songs.find(item => item.id === params.get('song'))
            : null;
        if (params.get('tool') === 'edit' && !song) {
            back();
        } else {
            editor.addEventListener('close', back, { once: true });
            openEditor(song);
        }
    }
}
if (player) {
    document.querySelector('.display-toolbar').hidden = false;
    $('displaySurface').hidden = false;
    player.publish();
}
document.body.removeAttribute('data-booting');
