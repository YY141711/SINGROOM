// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from './helpers/editor-vm.mjs';
test('Editor backdrop and Escape require confirmation; cancelling keeps unsaved editor open', async () => {
    const nodes = new Map();
    class Node {
        constructor(id) {
            this.id = id;
            this.handlers = {};
            this.open = false;
            nodes.set(id, this);
        }
        addEventListener(type, fn) {
            (this.handlers[type] ??= []).push(fn);
        }
        showModal() {
            this.open = true;
        }
        close() {
            this.open = false;
            for (const fn of this.handlers.close || []) fn({});
        }
        dispatchEvent(event) {
            for (const fn of this.handlers[event.type] || []) fn(event);
            return !event.defaultPrevented;
        }
        getBoundingClientRect() {
            return { left: 100, right: 600, top: 100, bottom: 600 };
        }
        before(node) {
            nodes.set(node.id, node);
        }
        prepend(node) {
            this.back = node;
        }
    }
    const add = new Node('addDialog'),
        confirm = new Node('menuConfirm');
    add.open = true;
    new Node('menuConfirmText');
    new Node('menuConfirmYes');
    new Node('menuConfirmSave');
    let saved = false;
    new Node('songForm').requestSubmit = () => { saved = true; add.close(); };
    const doc = {
        getElementById: (id) => nodes.get(id),
        createElement: () => new Node(''),
        querySelectorAll: () => [add, confirm],
        addEventListener() {},
    };
    const source = fs
        .readFileSync(new URL('../public/menu-ui.js', import.meta.url), 'utf8')
        .replace(/^import[\s\S]*?;\r?\n/gm, '')
        .replace(/^export (?=(?:async )?function)/gm, '');
    vm.runInNewContext(source, {
        document: doc,
        $: (id) => nodes.get(id),
        Event,
        Promise,
        uiText: key => key,
        dialogChanged: () => true,
        watchDialog() {},
    });
    const tick = () => new Promise((resolve) => setImmediate(resolve));
    add.handlers.click[0]({ target: add, clientX: 10, clientY: 10 });
    assert.equal(confirm.open, true);
    assert.equal(add.open, true);
    confirm.close();
    await tick();
    assert.equal(add.open, true);
    let prevented = false;
    add.handlers.cancel[0]({
        isTrusted: true,
        preventDefault() {
            prevented = true;
        },
    });
    assert.equal(prevented, true);
    assert.equal(confirm.open, true);
    assert.equal(add.open, true);
    nodes.get('menuConfirmYes').onclick();
    await tick();
    assert.equal(add.open, false);
    assert.equal(confirm.open, false);
    add.open = true;
    add.handlers.click[0]({ target: add, clientX: 10, clientY: 10 });
    nodes.get('menuConfirmSave').onclick();
    await tick();
    assert.equal(saved, true);
    assert.equal(add.open, false);
});
