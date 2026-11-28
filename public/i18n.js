// SPDX-License-Identifier: GPL-3.0-only
import japanese from './locales/ja.json' with { type: 'json' };
import config from './locales/config.json' with { type: 'json' };

export function createTranslator(primary, fallback = {}) {
    return (key, values = {}) => {
        const message = primary[key] ?? fallback[key];
        if (typeof message !== 'string') throw Error('Unknown message key: ' + key);
        return message.replace(/\{p(\d+)\}/g, (match, index) =>
            Object.hasOwn(values, index) ? String(values[index]) : match,
        );
    };
}

export const language = /^[a-z]{2,3}(?:-[A-Za-z0-9]+)*$/.test(config.language || '')
    ? config.language
    : 'ja';
let selected = japanese;
if (language !== 'ja') {
    try {
        const loaded = await import(`./locales/${language}.json`, { with: { type: 'json' } });
        if (loaded.default && typeof loaded.default === 'object') selected = loaded.default;
    } catch (error) {
        console.warn('Language file unavailable; using Japanese.', error.message);
    }
}
export const t = createTranslator(selected, japanese);
