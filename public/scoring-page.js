// SPDX-License-Identifier: GPL-3.0-only
import { $, db, api, change, toast } from './shared.js';
import { t } from './i18n.js';
import { confirmMenu } from './menu-ui.js';

let selected = 'normal';
let status = null,
    saving = false,
    refreshTicket = 0;
const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const dialog = document.createElement('section');
dialog.id = 'scoringDialog';
dialog.innerHTML = `<h2>${t('scoring.title')}</h2><div class="scoring-layout"><nav class="scoring-sidebar"><button data-mode="normal">${t('scoring.normal')}</button><button data-mode="ai">${t('scoring.ai')}</button><button class="scoring-off">${t('scoring.off')}</button></nav><section class="scoring-description"><h3></h3><p></p><div id="aiScoringOptions"><p id="aiScoringStatus" role="status"></p><p>${t('ai.privacy')}</p><div class="ai-model-controls"><button id="aiModelInstalled">${t('ai.model.installed')}</button><button id="aiModelChoose">${t('ai.model.choose')}</button><button id="aiModelRefresh">${t('ai.refresh')}</button></div><input id="aiModelFile" type="file" accept=".ckpt" hidden><small>${t('ai.model.help')}</small><label class="ai-device">${t('ai.device')}<select id="aiScoringDevice"><option value="cpu">${t('ai.device.cpu')}</option><option value="auto">${t('ai.device.auto')}</option><option value="cuda">${t('ai.device.cuda')}</option></select></label><small>${t('ai.load')}</small></div><button class="primary" id="scoringEnable"></button></section></div>`;
document.body.append(dialog);
let navigate;
export function configureScoringPage(view) {
    navigate = view;
    dialog.hidden = true;
    dialog.classList.add('scoring-page');
    document.getElementById('browsePanel').append(dialog);
}
function render() {
    const active = db.settings.scoring !== false;
    const mode = db.settings.aiScoring === true ? 'ai' : 'normal';
    dialog.querySelector('h3').textContent = t('scoring.' + selected);
    dialog.querySelector('p').textContent = t('scoring.description.' + selected);
    for (const button of dialog.querySelectorAll('[data-mode]')) {
        button.classList.toggle('selected', button.dataset.mode === selected);
        button.setAttribute('aria-pressed', String(button.dataset.mode === selected));
    }
    const enable = $('scoringEnable');
    enable.textContent = t('scoring.enable.' + selected);
    enable.setAttribute(
        'aria-disabled',
        String(saving || (selected === 'ai' && !status?.ready) || (active && mode === selected)),
    );
    $('aiScoringOptions').hidden = selected !== 'ai';
    $('aiScoringDevice').value = db.settings.aiScoringDevice || 'cpu';
    $('aiScoringStatus').textContent = t(
        !status
            ? 'ai.checking'
            : status.ready
              ? 'ai.ready'
              : status.installed
                ? 'ai.needModel'
                : 'ai.needSetup',
    );
    $('aiModelInstalled').hidden = $('aiModelChoose').hidden = !local;
    $('aiModelInstalled').disabled = saving || !status?.installed || status?.busy;
    $('aiModelChoose').disabled = saving || status?.busy;
    dialog.querySelector('.scoring-off').hidden = !active;
    $('scoringToggle').classList.toggle('enabled', active);
}
async function refresh() {
    const ticket = ++refreshTicket;
    try {
        const latest = await api('/api/ai-scoring/status');
        if (ticket !== refreshTicket) return;
        status = latest;
    } catch (error) {
        if (ticket !== refreshTicket) return;
        status = null;
        toast(error.message);
    }
    render();
}
async function registerModel(file) {
    if (!(await confirmMenu(t('ai.model.confirm'), t('ai.model.trust')))) return;
    saving = true;
    render();
    try {
        await api('/api/ai-scoring/' + (file ? 'model' : 'model-installed'), {
            method: 'POST',
            headers: {
                'Content-Type': 'application/octet-stream',
                'X-Singroom-Trusted-Model': 'yes',
            },
            body: file || new Uint8Array(),
        });
        toast(t('ai.model.saved'));
    } catch (error) {
        toast(error.message);
    } finally {
        saving = false;
        await refresh();
    }
}
$('aiModelInstalled').onclick = () => registerModel();
$('aiModelChoose').onclick = () => $('aiModelFile').click();
$('aiModelFile').onchange = () => {
    const file = $('aiModelFile').files[0];
    if (file) registerModel(file);
    $('aiModelFile').value = '';
};
$('aiModelRefresh').onclick = refresh;
$('aiScoringDevice').onchange = async () => {
    try {
        await change('settings', { settings: { aiScoringDevice: $('aiScoringDevice').value } });
    } catch (error) {
        toast(error.message);
    }
};
dialog.addEventListener('click', async (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.mode) {
        selected = button.dataset.mode;
        render();
        if (selected === 'ai') refresh();
        return;
    }
    if (button.id !== 'scoringEnable' && !button.classList.contains('scoring-off')) return;
    if (button.getAttribute('aria-disabled') === 'true') return;
    if (button.id === 'scoringEnable' && selected === 'ai') {
        await refresh();
        if (!status?.ready || saving) return;
    }
    try {
        await change('settings', {
            settings: { scoring: button.id === 'scoringEnable', aiScoring: selected === 'ai' },
        });
        render();
    } catch (error) {
        toast(error.message);
    }
});
export function openScoringPage() {
    selected = db.settings.aiScoring === true ? 'ai' : 'normal';
    render();
    navigate?.('scoring');
    refresh();
}
