// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createTranslator, t } from '../public/i18n.js';
import { renderStaticHtml } from '../public/i18n-html.js';

test('Message lookup supports language fallback without translating inserted user data', () => {
    const translate = createTranslator({ greeting: 'Hello {p0}' }, { saved: '保存しました' });
    assert.equal(translate('greeting', ['歌詞 {p1}']), 'Hello 歌詞 {p1}');
    assert.equal(translate('saved'), '保存しました');
    assert.throws(() => translate('missing'), /Unknown message key/);
});

test('Every extracted UI key exists and static page resolves before UI initialization', () => {
    const root = new URL('../public/', import.meta.url);
    for (const name of fs.readdirSync(root).filter((name) => name.endsWith('.js'))) {
        const code = fs.readFileSync(new URL(name, root), 'utf8');
        for (const match of code.matchAll(/uiText\('([^']+)'\s*[,)]/g)) {
            assert.equal(typeof t(match[1]), 'string', name + ': ' + match[1]);
        }
    }
    const html = renderStaticHtml(fs.readFileSync(new URL('index.html', root), 'utf8'));
    assert.ok(!html.includes('@@i18n:'));
    assert.ok(html.includes('id="timelineDialog"'));
    assert.ok(html.includes('曲名'));
    assert.equal(renderStaticHtml('<p>登録した歌詞</p>'), '<p>登録した歌詞</p>');
});
