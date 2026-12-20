import { t as uiText } from './i18n.js';
import './update-drop.js';
// SPDX-License-Identifier: GPL-3.0-only
import { $, api, toast } from './shared.js';
import { confirmMenu } from './menu-ui.js';
const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
let current = null,
    pending = null,
    waiting = false;
const button = $('updateInspect'),
    file = $('updateZip'),
    status = $('updateStatus'),
    apply = $('updateApply'),
    auto = $('updateAutoApply');
const githubCheck = $('updateGitHubCheck'),
    githubDownload = $('updateGitHubDownload'),
    githubDetails = $('updateGitHubDetails'),
    githubProgress = $('updateGitHubProgress'),
    githubStatus = $('updateGitHubStatus');
let online = null;
const scheduleEnabled = $('updateScheduleEnabled'), scheduleUnit = $('updateScheduleUnit'),
    scheduleAmount = $('updateScheduleAmount'), scheduleSave = $('updateScheduleSave');
let offeredVersion = null;
function scheduleInputs() {
    scheduleUnit.disabled = !scheduleEnabled.checked || !local;
    scheduleAmount.hidden = scheduleUnit.value === 'startup';
    scheduleAmount.max = scheduleUnit.value === 'hours' ? 168 : 1440;
}
scheduleUnit.onchange = scheduleEnabled.onchange = scheduleInputs;
scheduleEnabled.disabled = scheduleSave.disabled = !local;
scheduleSave.onclick = async () => {
    try {
        const unit = scheduleUnit.value;
        await api('/api/update/schedule', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ enabled: scheduleEnabled.checked, unit,
                amount: unit === 'startup' ? 1 : Number(scheduleAmount.value) }),
        });
        $('updateScheduleStatus').textContent = uiText('update.schedule.saved');
    } catch (error) {
        $('updateScheduleStatus').textContent = error.message;
    }
};
function showOffer(update) {
    online = update;
    githubDetails.textContent = 'v' + current.version + ' → v' + update.version +
        ' · ' + (update.size / 1024 ** 2).toFixed(1) + ' MiB\n' + update.notes;
    githubDetails.hidden = githubDownload.hidden = false;
}
button.disabled = !local;
file.disabled = !local;
auto.disabled = !local;
githubCheck.disabled = true;
async function info() {
    if (!local) {
        status.textContent = uiText('update-ui.0d95ac375c86');
        return;
    }
    try {
        current = await api('/api/update/status');
        if (current.schedule) {
            scheduleEnabled.checked = current.schedule.enabled;
            scheduleUnit.value = current.schedule.unit;
            scheduleAmount.value = current.schedule.amount;
            scheduleInputs();
        }
        if (current.offer && !waiting && !githubDownload.disabled) showOffer(current.offer);
        githubCheck.disabled = !current.layout;
        $('installedVersion').textContent = uiText('update-ui.89ae3a47d740') + current.version;
        if (!current.layout) status.textContent = uiText('update-ui.6a7c8b57846b');
        else if (current.last?.state === 'error')
            status.textContent = uiText('update-ui.cc86be944d8e') + current.last.error;
    } catch (e) {
        status.textContent = e.message;
    }
}
$('settingsDialog').addEventListener('toggle', () => {
    if ($('settingsDialog').open) info();
});
file.onchange = () => {
    pending = null;
    apply.hidden = true;
};
function onlineStatus(message) {
    githubStatus.textContent = message;
    githubStatus.hidden = !message;
}
githubCheck.onclick = async () => {
    githubCheck.disabled = true;
    githubDownload.hidden = true;
    githubDetails.hidden = true;
    online = null;
    onlineStatus(uiText('update.github.checking'));
    try {
        ({ update: online } = await api('/api/update/github/check', { method: 'POST' }));
        if (!online) {
            onlineStatus(uiText('update.github.current'));
            return;
        }
        showOffer(online);
        onlineStatus('');
    } catch (error) {
        onlineStatus(error.message);
    } finally {
        githubCheck.disabled = false;
    }
};
githubDownload.onclick = async () => {
    if (!online || githubDownload.disabled || waiting) return;
    if (!(await confirmMenu(uiText('update.github.confirm', { 0: online.version })))) return;
    githubCheck.disabled = true;
    githubDownload.disabled = true;
    apply.hidden = true;
    button.disabled = true;
    file.disabled = true;
    auto.disabled = true;
    pending = null;
    githubProgress.max = online.size;
    githubProgress.value = 0;
    githubProgress.hidden = false;
    onlineStatus(uiText('update.github.downloading'));
    let polling = true;
    const timer = setInterval(async () => {
        try {
            const { onlineProgress } = await api('/api/update/status');
            if (!polling || !onlineProgress) return;
            githubProgress.value = onlineProgress.bytes;
            if (onlineProgress.phase === 'verify')
                onlineStatus(uiText('update.github.verifying'));
        } catch {}
    }, 400);
    try {
        pending = await api('/api/update/github/download', { method: 'POST' });
        githubDownload.hidden = true;
        apply.hidden = false;
        onlineStatus('');
    } catch (error) {
        onlineStatus(error.message);
    } finally {
        polling = false;
        clearInterval(timer);
        githubProgress.hidden = true;
        githubCheck.disabled = false;
        githubDownload.disabled = false;
        button.disabled = false;
        file.disabled = false;
        auto.disabled = false;
    }
    if (pending) await startUpdate(true);
};
button.onclick = async () => {
    const autoUpdate = auto.checked;
    const f = file.files[0];
    if (!f) return toast(uiText('update-ui.637450de3ede'));
    if (
        !(await confirmMenu(
            uiText('update-ui.8bc7376ff134') + (autoUpdate ? uiText('update-ui.df371a67db5c') : ''),
        ))
    )
        return;
    button.disabled = true;
    file.disabled = true;
    auto.disabled = true;
    githubDownload.disabled = true;
    githubCheck.disabled = true;
    apply.hidden = true;
    status.textContent = uiText('update-ui.52d5452c6c04');
    try {
        pending = await api('/api/update/inspect', {
            method: 'POST',
            headers: { 'Content-Type': 'application/zip' },
            body: f,
        });
        status.textContent =
            'v' +
            pending.currentVersion +
            ' → v' +
            pending.version +
            '。' +
            pending.preserves.join('、') +
            uiText('update-ui.f1c0a91134d2') +
            pending.backup;
        apply.hidden = false;
        if (autoUpdate) await startUpdate(true);
    } catch (e) {
        pending = null;
        status.textContent = e.message;
        toast(e.message);
    } finally {
        if (!waiting) {
            button.disabled = false;
            file.disabled = false;
            auto.disabled = false;
            githubDownload.disabled = false;
            githubCheck.disabled = false;
        }
    }
};
async function startUpdate(confirmed = false) {
    if (!pending || waiting) return;
    if (
        !confirmed &&
        !(await confirmMenu('v' + pending.version + uiText('update-ui.65af67ace8a4')))
    )
        return;
    waiting = true;
    apply.disabled = true;
    button.disabled = true;
    file.disabled = true;
    auto.disabled = true;
    githubDownload.disabled = true;
    githubCheck.disabled = true;
    try {
        await api('/api/update/apply', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                id: pending.id,
                reopenWindow: false,
                touchWindow: new URLSearchParams(location.search).has('touch'),
            }),
        });
        apply.disabled = true;
        button.disabled = true;
        file.disabled = true;
        status.textContent = uiText('update-ui.fd6a73ab4f1f');
        const deadline = Date.now() + 1800000;
        await new Promise((r) => setTimeout(r, 1500));
        while (Date.now() < deadline) {
            await new Promise((r) => setTimeout(r, 1500));
            try {
                const next = await api('/api/update/status');
                if (next.last?.state === 'success' && next.version === pending.version) {
                    if (next.last.warning) toast(next.last.warning);
                    location.reload();
                    return;
                }
                if (['migrating', 'restarting'].includes(next.last?.state))
                    status.textContent =
                        next.last.state === 'migrating'
                            ? uiText('update-ui.b4057ee290c5') +
                              (next.last.directory || uiText('update-ui.04f46f8ed7b7')) +
                              uiText('update-ui.ed944a5d863e')
                            : uiText('update-ui.c462d75c8e0d');
                if (next.last?.state === 'error') {
                    status.textContent =
                        uiText('update-ui.deb0d642d729') +
                        next.last.error +
                        (next.last.restored
                            ? uiText('update-ui.6524b839e2c8')
                            : uiText('update-ui.ec28d9201859'));
                    waiting = false;
                    return;
                }
            } catch {}
        }
        waiting = false;
        status.textContent = uiText('update-ui.710034ff65a0');
    } catch (e) {
        waiting = false;
        status.textContent = e.message;
        toast(e.message);
    } finally {
        if (!waiting) {
            apply.disabled = false;
            button.disabled = false;
            file.disabled = false;
            auto.disabled = false;
            githubDownload.disabled = false;
            githubCheck.disabled = false;
        }
    }
}
apply.onclick = () => startUpdate(false);
info();
if (local && typeof setInterval === 'function') setInterval(async () => {
    try {
        const state = await api('/api/update/status');
        if (state.offer && state.schedule?.enabled && state.offer.version !== offeredVersion && !waiting) {
            offeredVersion = state.offer.version;
            current = state;
            showOffer(state.offer);
            toast(uiText('update.schedule.available', { 0: offeredVersion }));
        }
    } catch {}
}, 30000);
