// SPDX-License-Identifier: GPL-3.0-only
export function normalizeWindowFont(value) {
    if (typeof value !== 'string' || value.length > 160 || /[\u0000-\u001f\u007f]/.test(value)) {
        return null;
    }
    return value.trim();
}

export function windowFontFamily(value) {
    const name = normalizeWindowFont(value);
    return name ? '"' + name.replace(/["\\]/g, '\\$&') + '"' : '';
}

