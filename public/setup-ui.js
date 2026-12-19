import { t as uiText } from './i18n.js';
// SPDX-License-Identifier: GPL-3.0-only
import { $, api, toast } from './shared.js';
import { confirmMenu } from './menu-ui.js';
const labels = {
    alignment: uiText('setup-ui.0c63a7bbbe45'),
    vocals: uiText('setup-ui.59e21904254e'),
    melody: uiText('setup-ui.6329bcf9cd11'),
    gpu: uiText('setup-ui.e6740f8f805f'),
    whisperx: uiText('setup-ui.384509c348c3'),
    aiScoring: uiText('ai.setup'),
};
const sizes = {
    alignment: uiText('setup.environment.alignment'),
    vocals: uiText('setup.environment.vocals'),
    melody: uiText('setup.environment.melody'),
    gpu: uiText('setup.environment.gpu'),
    whisperx: uiText('setup.environment.whisperx'),
    aiScoring: uiText('setup.environment.aiScoring'),
};
const storage = document.createElement('strong');
storage.id = 'setupStorageSummary';
storage.textContent = uiText('setup-ui.1cb98d1ad338');
$('setupButtons').before(storage);
const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const setupControls = new Map();
const removeControls = new Map();
for (const [kind, label] of Object.entries(labels)) {
    const button = document.createElement('button');
    button.textContent = label + uiText('setup-ui.76f769f6323f');
    const size = document.createElement('small');
    size.textContent = uiText('setup.environment.' + kind);
    button.append(size);
    setupControls.set(kind, button);
    button.disabled = !local;
    button.onclick = async () => {
        if (!(await confirmMenu(label + uiText('setup-ui.871c4a0fcfed'), sizes[kind]))) return;
        button.disabled = true;
        try {
            const { id } = await api('/api/system/setup', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ kind }),
            });
            toast(uiText('setup-ui.03f948e7a890'));
            while (true) {
                await new Promise((r) => setTimeout(r, 2000));
                const job = await api('/api/system/setup/' + id);
                if (job.state === 'running') continue;
                if (job.state === 'error') throw Error(job.error);
                toast(uiText('setup-ui.ce9fbc6ac0e8'));
                if (await confirmMenu(uiText('setup-ui.3a80812457ad'))) location.reload();
                break;
            }
        } catch (e) {
            toast(e.message);
        } finally {
            button.disabled = false;
            refreshInstalled();
        }
    };
    const row = document.createElement('div');
    row.className = 'setup-row';
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'setup-remove';
    remove.textContent = uiText('setup.remove');
    removeControls.set(kind, remove);
    remove.disabled = !local;
    remove.onclick = async () => {
        if (
            !(await confirmMenu(
                label + '：' + uiText('setup.remove'),
                uiText(kind === 'gpu' ? 'setup.remove.gpu' : 'setup.remove.confirm'),
            ))
        )
            return;
        remove.disabled = button.disabled = true;
        try {
            const { id } = await api('/api/system/setup-remove', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ kind }),
            });
            while (true) {
                await new Promise((resolve) => setTimeout(resolve, 800));
                const job = await api('/api/system/setup/' + id);
                if (job.state === 'running') continue;
                if (job.state === 'error') throw Error(job.error);
                toast(uiText('setup.removed'));
                break;
            }
        } catch (error) {
            toast(error.message);
        } finally {
            remove.disabled = !local;
            refreshInstalled();
            measureStorage();
        }
    };
    row.append(button, remove);
    $('setupButtons').append(row);
}
const measured = document.createElement('p');
measured.id = 'setupMeasuredStorage';
storage.after(measured);
let storageLoading = false;
async function measureStorage() {
    if (!local || storageLoading) return;
    storageLoading = true;
    measured.textContent = uiText('setup.storage.measuring');
    try {
        const result = await api('/api/system/setup-storage');
        measured.textContent =
            uiText('setup.storage.current') +
            (result.bytes / 1024 ** 3).toFixed(2) +
            ' GB' +
            (result.complete ? '' : uiText('setup.storage.incomplete'));
    } catch (error) {
        measured.textContent = error.message;
    } finally {
        storageLoading = false;
    }
}
new MutationObserver(() => {
    if ($('settingsDialog').open) {
        measureStorage();
        refreshInstalled();
    }
}).observe($('settingsDialog'), { attributes: true, attributeFilter: ['open'] });
async function refreshInstalled() {
    if (!local) return;
    try {
        const result = await api('/api/system/setup');
        for (const [kind, button] of setupControls) {
            button.disabled = result.installed?.[kind] === true;
            button.classList.toggle('installed', result.installed?.[kind] === true);
            button.title = button.disabled ? uiText('setup.installed') : '';
            removeControls.get(kind).disabled = result.installed?.[kind] !== true;
        }
    } catch (error) {
        measured.textContent = error.message;
    }
}
const browserButton = $('browserSettingsOpen');
const browserStatus = $('browserSettingsStatus');
function showBrowserStatus(message) {
    browserStatus.textContent = message;
    browserStatus.hidden = !message;
}
browserButton.disabled = !local;
if (!local) showBrowserStatus(uiText('browserSettings.local'));
browserButton.onclick = async () => {
    browserButton.disabled = true;
    showBrowserStatus(uiText('browserSettings.waiting'));
    try {
        const { saved } = await api('/api/system/browser-settings', { method: 'POST' });
        showBrowserStatus(saved ? uiText('browserSettings.saved') : '');
    } catch (error) {
        showBrowserStatus(error.message);
    } finally {
        browserButton.disabled = false;
    }
};
$('reopenWindows').onclick = async () => {
    if (await confirmMenu(uiText('setup-ui.a873f05f62b6'))) location.reload();
};
