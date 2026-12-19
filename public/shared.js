import { t as uiText } from './i18n.js';
// SPDX-License-Identifier: GPL-3.0-only
import { windowFontFamily } from './window-font.js';
import { userMessage } from './user-errors.js';
export const $ = (id) => document.getElementById(id);
export async function api(url, options) {
    try {
        const r = await fetch(url, options);
        const d = await r.json();
        if (r.status === 409 && d.error === 'STUDIO_SETTINGS_CHANGED')
            throw Error(uiText('studio.changed'));
        if (!r.ok) throw Error(d.error || uiText('shared.cd649c26eaa9'));
        return d;
    } catch (error) {
        throw Error(userMessage(error));
    }
}
function raiseToast() {
    const el = $('toast');
    if (typeof el.showPopover === 'function') {
        if (el.matches(':popover-open')) el.hidePopover();
        el.showPopover();
    } else {
        const dialogs = [...document.querySelectorAll('dialog[open]')];
        (dialogs.at(-1) || document.fullscreenElement || document.body).append(el);
    }
}
export function toast(message, relay = true, kind = '') {
    message = userMessage(message);
    if (relay && new URLSearchParams(location.search).has('touch'))
        channel.postMessage({ type: 'notice', message });
    const el = $('toast');
    el.dataset.kind = kind;
    el.textContent = message;
    el.style.display = 'block';
    raiseToast();
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => {
        if (typeof el.hidePopover === 'function' && el.matches(':popover-open')) el.hidePopover();
        el.style.display = 'none';
    }, 6500);
}
new MutationObserver((records) => {
    if (
        $('toast').style.display === 'block' &&
        records.some((r) => r.target.tagName === 'DIALOG' && r.target.open)
    )
        raiseToast();
}).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });
// A second scan can change only the fragment. The browser then keeps the failed page.
const pairingCode = () => new URLSearchParams(location.hash.slice(1)).get('pair');
function retryOnScan() {
    window.addEventListener('hashchange', () => {
        if (pairingCode()) location.reload();
    });
}
const pairing = pairingCode();
if (pairing) {
    history.replaceState(null, '', location.pathname + location.search);
    try {
        await api('/api/pair', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: pairing }),
        });
    } catch (error) {
        const message = document.createElement('p');
        message.id = 'pairingError';
        message.setAttribute('role', 'alert');
        message.textContent = uiText('pairing.failed');
        document.body.removeAttribute('data-booting');
        document.body.replaceChildren(message);
        retryOnScan();
        throw error;
    }
}
const client = crypto.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now();
const events = new EventSource('/api/events?client=' + client);
export const channel = {
    onmessage: null,
    send(data) {
        return api('/api/events', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ client, data }),
        });
    },
    postMessage(data) {
        channel.send(data).catch((e) => console.warn(e.message));
    },
};
events.onmessage = (e) => {
    try {
        channel.onmessage?.({ data: JSON.parse(e.data) });
    } catch (err) {
        console.error(err);
    }
};
let loadedVersion = null;
events.onopen = async () => {
    channel.postMessage({ type: 'hello' });
    try {
        const { version } = await api('/api/version');
        if (loadedVersion && loadedVersion !== version) {
            location.reload();
            return;
        }
        loadedVersion = version;
    } catch {}
};
// randomUUID is unavailable on plain HTTP LAN origins. IDs do not carry authentication.
if (!crypto.randomUUID)
    crypto.randomUUID = () =>
        'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
            const r = crypto.getRandomValues(new Uint8Array(1))[0] & 15;
            return (c === 'x' ? r : (r & 3) | 8).toString(16);
        });

export let db;
try {
    db = await api('/api/library');
    applyWindowFont();
} catch (e) {
    const message = document.createElement('p');
    message.textContent = e.message + uiText('shared.7def62ba4765');
    message.style.cssText = 'padding:40px;font-size:24px';
    document.body.removeAttribute('data-booting');
    document.body.replaceChildren(message);
    retryOnScan();
    throw e;
}
function applyWindowFont() {
    const style = document.documentElement.style;
    const family = windowFontFamily(db.settings.windowFont);
    if (family) style.setProperty('--window-font', family);
    else style.removeProperty('--window-font');
}
export async function reload() {
    db = await api('/api/library');
    applyWindowFont();
    return db;
}
export async function change(action, values = {}) {
    db = await api('/api/change', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...values }),
    });
    applyWindowFont();
    channel.postMessage({ type: 'refresh' });
    window.dispatchEvent(new Event('librarychange'));
    return db;
}
