// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from './helpers/editor-vm.mjs';
function harness({ auto = false, failInspect = false, failApply = false, consent = true } = {}) {
    const elements = new Map(),
        calls = [],
        confirmations = [];
    let updated = false,
        reloads = 0;
    const $ = (id) => {
        if (!elements.has(id))
            elements.set(id, {
                disabled: false,
                hidden: false,
                checked: false,
                files: [{ name: 'release.zip' }],
                addEventListener() {},
            });
        return elements.get(id);
    };
    $('updateAutoApply').checked = auto;
    const api = async (url, opts) => {
        calls.push({ url, opts });
        if (url === '/api/update/inspect') {
            assert.equal($('updateZip').disabled, true);
            assert.equal($('updateAutoApply').disabled, true);
            if (failInspect) throw Error('ZIPが破損しています');
            return {
                id: 'verified',
                currentVersion: '3.0.4',
                version: '3.0.5',
                preserves: ['曲'],
                backup: 'バックアップ',
            };
        }
        if (url === '/api/update/apply') {
            if (failApply) throw Error('演奏を終了してください');
            updated = true;
            return { ok: true };
        }
        return {
            version: updated ? '3.0.5' : '3.0.4',
            layout: true,
            last: updated ? { state: 'success' } : null,
        };
    };
    const ctx = {
        $,
        api,
        toast() {},
        confirmMenu: async (text) => {
            confirmations.push(text);
            return consent;
        },
        location: {
            hostname: 'localhost',
            search: '',
            reload() {
                reloads++;
            },
        },
        URLSearchParams,
        Date,
        setTimeout: (f) => queueMicrotask(f),
        Promise,
    };
    vm.runInNewContext(
        fs
            .readFileSync(new URL('../public/update-ui.js', import.meta.url), 'utf8')
            .replace(/^import[\s\S]*?;\r?\n/gm, ''),
        ctx,
    );
    return { $, calls, confirmations, reloads: () => reloads };
}
test('Checked option automatically applies once after successful ZIP inspection with one upfront confirmation', async () => {
    const h = harness({ auto: true });
    await h.$('updateInspect').onclick();
    assert.equal(h.calls.filter((c) => c.url === '/api/update/apply').length, 1);
    assert.equal(h.confirmations.length, 1);
    assert.match(h.confirmations[0], /追加の確認なし/);
    assert.equal(
        JSON.parse(h.calls.find((c) => c.url === '/api/update/apply').opts.body).reopenWindow,
        false,
    );
    assert.equal(h.reloads(), 1);
});
test('Unchecked option stops at inspection and manual Apply still confirms', async () => {
    const h = harness();
    await h.$('updateInspect').onclick();
    assert.equal(h.calls.filter((c) => c.url === '/api/update/apply').length, 0);
    assert.equal(h.$('updateApply').hidden, false);
    assert.equal(h.$('updateZip').disabled, false);
    await h.$('updateApply').onclick();
    assert.equal(h.confirmations.length, 2);
    assert.equal(h.calls.filter((c) => c.url === '/api/update/apply').length, 1);
});
test('Inspection failure or canceled consent never starts updating', async () => {
    for (const options of [
        { auto: true, failInspect: true },
        { auto: true, consent: false },
    ]) {
        const h = harness(options);
        await h.$('updateInspect').onclick();
        assert.equal(h.calls.filter((c) => c.url === '/api/update/apply').length, 0);
        assert.equal(h.$('updateInspect').disabled, false);
    }
});
test('Apply failure restores controls and does not leave a permanent waiting state', async () => {
    const h = harness({ auto: true, failApply: true });
    await h.$('updateInspect').onclick();
    assert.equal(h.$('updateApply').disabled, false);
    assert.equal(h.$('updateInspect').disabled, false);
    assert.equal(h.$('updateZip').disabled, false);
    assert.equal(h.$('updateAutoApply').disabled, false);
    assert.match(h.$('updateStatus').textContent, /演奏/);
});
