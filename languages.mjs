// SPDX-License-Identifier: GPL-3.0-only
import fs from 'node:fs';
import path from 'node:path';
import { createTranslator } from './public/i18n.js';
export function languages(root) {
    const directory = path.join(root, 'public/locales');
    return fs
        .readdirSync(directory)
        .filter((name) => /^[a-z]{2,3}(?:-[A-Za-z0-9]+)*\.json$/.test(name))
        .flatMap((name) => {
            try {
                const data = JSON.parse(fs.readFileSync(path.join(directory, name), 'utf8'));
                return [{ code: name.slice(0, -5), name: data._name || name.slice(0, -5) }];
            } catch {
                return [];
            }
        });
}
export function localeFor(root, requested) {
    if (requested === undefined) {
        try {
            requested = JSON.parse(
                fs.readFileSync(path.join(root, 'public/locales/config.json'), 'utf8'),
            ).language;
        } catch {}
    }
    const language = languages(root).some((item) => item.code === requested) ? requested : 'ja';
    const directory = path.join(root, 'public/locales');
    return {
        language,
        translate: createTranslator(
            JSON.parse(fs.readFileSync(path.join(directory, language + '.json'), 'utf8')),
            JSON.parse(fs.readFileSync(path.join(directory, 'ja.json'), 'utf8')),
        ),
    };
}
