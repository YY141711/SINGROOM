// SPDX-License-Identifier: GPL-3.0-only
import { language, t } from './i18n.js';

// Only developer-authored static HTML contains these markers. Never apply to song data.
export function renderStaticHtml(html, translate = t, selectedLanguage = language) {
    return html
        .replace(/@@i18n:([\w.-]+)@@/g, (_, key) => translate(key))
        .replace(/(<html\s+lang=")[^"]*(")/, '$1' + selectedLanguage + '$2');
}
