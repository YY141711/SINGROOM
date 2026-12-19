// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { EventEmitter } from 'node:events';
import { splitCue, TimelineHistory } from '../public/timeline-edit-model.js';
import { captionCharacters, captionReading, captionWithRuby } from '../public/caption-edit.js';
import { rubyHTML } from '../public/model.js';
import { renderRolling } from '../public/rolling-lyrics.js';
import { splitKaraoke, joinKaraoke, validateOkm } from '../public/karaoke-data.js';
import { watchUpdateCompletion } from '../update-service.mjs';
import {
    notifyUpdateComplete, readBrowserPreference, reopenApplication, saveBrowserPreference,
} from '../update-windows.mjs';
import { guideForSave, mediaName } from '../public/editor-media.js';
import fs from 'node:fs';
import vm from './helpers/editor-vm.mjs';
test('Split dialog drag chooses a text gap, commits only on confirmation and leaves source intact', async () => {
    const objects = {
            '.split-index': { value: '1' },
            '.split-time': { value: '0' },
            '.split-marker': { style: {}, setAttribute() {}, setPointerCapture() {} },
            '.split-text': { getBoundingClientRect: () => ({ left: 10 }) },
            '.split-preview': {},
            '[data-split-apply]': {},
            '[data-split-cancel]': {},
            '.dialog-actions': { prepend() {} },
        },
        letters = Array.from({ length: 5 }, (_, i) => ({ offsetLeft: i * 20 })),
        events = {};
    const dialog = {
        querySelector: (k) => objects[k],
        querySelectorAll: () => letters,
        addEventListener(k, f) {
            events[k] = f;
        },
        showModal() {},
        close() {
            events.close();
        },
        remove() {},
    };
    const context = {
        document: {
            createElement: (tag) => (tag === 'button' ? { dataset: {} } : dialog),
            body: { append() {} },
        },
        captionCharacters,
        splitCue,
        rubyHTML,
        esc: (s) => String(s),
        Intl,
        Array,
        Number,
        Math,
        Promise,
    };
    vm.runInNewContext(
        fs
            .readFileSync(new URL('../public/timeline-split-ui.js', import.meta.url), 'utf8')
            .replace(/^import[\s\S]*?;\r?\n/gm, '')
            .replace('export async function', 'async function'),
        context,
    );
    const cue = { text: '君と未来へ', start: 0, end: 10 },
        pending = context.chooseCaptionSplit(cue, 8);
    objects['.split-marker'].onpointerdown({ preventDefault() {}, pointerId: 1 });
    objects['.split-marker'].onpointermove({ clientX: 75 });
    assert.equal(Number(objects['.split-index'].value), 3);
    objects['[data-split-apply]'].onclick();
    const value = await pending;
    assert.equal(value.index, 3);
    assert.equal(value.time, 8);
    assert.equal(cue.text, '君と未来へ');
    let stopped = false;
    events.keydown({
        stopPropagation() {
            stopped = true;
        },
    });
    assert.equal(stopped, true);
});
test('File choice shows existing video/guide and changing video keeps generated guide status', () => {
    const input = () => ({
            files: [],
            classList: { add() {} },
            listeners: {},
            addEventListener(k, f) {
                this.listeners[k] = f;
            },
            after(w) {
                this.wrapper = w;
            },
            click() {},
        }),
        fields = Object.fromEntries(
            [
                'songFile',
                'visualFile',
                'analysisFile',
                'vocalSourceFile',
                'guideVocalFile',
                'scoreFile',
            ].map((k) => [k, input()]),
        );
    const context = {
        $: (k) => fields[k],
        mediaName,
        Map,
        document: {
            createElement: () => ({
                append(...items) {
                    this.children = items;
                },
            }),
        },
    };
    vm.runInNewContext(
        fs
            .readFileSync(new URL('../public/file-choices.js', import.meta.url), 'utf8')
            .replace(/^import[\s\S]*?;\r?\n/gm, '')
            .replaceAll('export ', ''),
        context,
    );
    context.showFileChoices({
        type: 'file',
        url: '/media/a.mp4',
        sourceName: '動画.mp4',
        guideVocal: { url: '/media/g.wav', name: 'ボーカル.wav' },
    });
    assert.match(fields.songFile.wrapper.children[0].textContent, /登録済み：動画.mp4/);
    assert.match(fields.guideVocalFile.wrapper.children[0].textContent, /ボーカル.wav/);
    context.showGeneratedGuide('/media/new.wav');
    fields.songFile.files = [{ name: '変更動画.mp4' }];
    fields.songFile.listeners.change();
    assert.match(fields.songFile.wrapper.children[0].textContent, /変更動画.mp4/);
    assert.match(
        fields.guideVocalFile.wrapper.children[0].textContent,
        /今回生成したガイドボーカル/,
    );
});
test('Explicit split character boundary is independent of split time, retains readings and outer spacing', () => {
    const c = {
        text: '君と未来へ',
        start: 0,
        end: 10,
        spaceBefore: true,
        spaceAfter: true,
        ruby: [
            { text: '君', reading: 'きみ' },
            { text: 'と' },
            { text: '未来', reading: 'あした' },
            { text: 'へ' },
        ],
    };
    const halves = splitCue(c, 8, false, 2);
    assert.deepEqual(
        halves.map((h) => h.text),
        ['君と', '未来へ'],
    );
    assert.equal(halves[0].end, 8);
    assert.equal(halves[1].lineBreak, false);
    assert.ok(rubyHTML(halves[1]).includes('あした'));
    assert.equal(halves[0].spaceBefore, true);
    assert.equal(halves[0].spaceAfter, false);
    assert.equal(halves[1].spaceBefore, false);
    assert.equal(halves[1].spaceAfter, true);
    assert.throws(() => splitCue(c, 5, false, 0));
    assert.throws(() => splitCue(c, 5, false, 100));
    assert.equal(c.text, '君と未来へ');
});
test('Splitting inside a reading token preserves original candidate and editable provisional readings', () => {
    const c = {
        text: '未来へ',
        start: 0,
        end: 3,
        ruby: [{ text: '未来', reading: 'あした' }, { text: 'へ' }],
    };
    const p = splitCue(c, 1, false, 1);
    assert.equal(p[0].readingCandidates[0].reading, 'あした');
    assert.ok(rubyHTML(p[0]).includes('<rt>'));
    assert.equal(p.map((x) => x.ruby.map((p) => p.reading || '').join('')).join(''), 'あした');
});
test('Characters keep grapheme sequences and editing can show word readings without changing data', () => {
    assert.deepEqual(captionCharacters('A👨‍👩‍👧B'), ['A', '👨‍👩‍👧', 'B']);
    const c = {
        text: '未来へ',
        words: [
            { surface: '未来', reading: 'みらい' },
            { surface: 'へ', reading: 'へ' },
        ],
    };
    assert.equal(captionReading(c), 'みらいへ');
    assert.ok(rubyHTML(captionWithRuby(c)).includes('<rt>'));
    assert.equal(c.ruby, undefined);
});
test('Independent caption spaces roundtrip through OKM and appear once at word edges; default is off', () => {
    const c = {
        text: '未来へ',
        start: 0,
        end: 2,
        spaceBefore: true,
        spaceAfter: true,
        words: [
            { surface: '未来', reading: 'みらい', start: 0, end: 1 },
            { surface: 'へ', reading: 'へ', start: 1, end: 2 },
        ],
    };
    const p = splitKaraoke({ cues: [c], duration: 2 }),
        r = joinKaraoke(p.lyrics, p.karaoke, p.pitch);
    assert.equal(r.cues[0].spaceBefore, true);
    assert.equal(r.cues[0].spaceAfter, true);
    const root = { innerHTML: '' };
    renderRolling(root, r.cues, 0.5, true);
    assert.equal((root.innerHTML.match(/&nbsp;/g) || []).length, 4);
    const invalid = structuredClone(p.karaoke);
    invalid.lines[0].spaceBefore = 'yes';
    assert.throws(() => validateOkm(invalid));
    assert.ok(!rubyHTML({ text: '通常' }).includes('&nbsp;'));
});
test('Split and spacing changes form reversible history snapshots', () => {
    const before = { cues: [{ text: 'テスト', start: 0, end: 3 }], notes: [] },
        after = { cues: splitCue(before.cues[0], 1, false, 1), notes: [] };
    after.cues[1].spaceAfter = true;
    const h = new TimelineHistory();
    h.record(before, after);
    assert.deepEqual(h.undo(after), before);
    assert.deepEqual(h.redo(before), after);
});
test('Window reopening uses a dedicated portable profile and returns to the chosen main/touch view', async () => {
    const calls = [];
    const start = (...args) => {
        calls.push(args);
        const c = new EventEmitter();
        c.unref = () => {};
        queueMicrotask(() => c.emit('spawn'));
        return c;
    };
    await reopenApplication(
        path.resolve('work/fake app/app'),
        { port: 19888, touchWindow: true },
        { start, platform: 'win32', exists: () => true, candidates: ['browser.exe'] },
    );
    assert.equal(calls[0][0], 'browser.exe');
    assert.ok(calls[0][1].includes('--app=http://localhost:19888/?touch=1'));
    assert.ok(calls[0][1][0].includes('UserData'));
    assert.equal(calls[0][2].detached, true);
    const temp = fs.mkdtempSync(path.join(tmpdir(), 'singroom-browser-'));
    try {
        const app = path.join(temp, 'app');
        const file = path.join(temp, 'UserData/data/browser.json');
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const defaults = [];
        const options = {
            start, platform: 'win32', exists: () => true, candidates: [],
            openDefault: async url => defaults.push(url),
        };
        await reopenApplication(app, { port: 19888 }, options);
        assert.deepEqual(defaults, ['http://localhost:19888/']);

        fs.writeFileSync(file, JSON.stringify({ mode: 'chromium',
            executable: 'C:/Program Files/CentBrowser/Application/chrome.exe' }));
        await reopenApplication(app, { port: 19888 }, options);
        assert.match(calls.at(-1)[0], /CentBrowser/);
        assert.match(calls.at(-1)[1][0], /browser-profile-[0-9a-f]{16}$/);

        fs.writeFileSync(file, JSON.stringify({ mode: 'firefox',
            executable: 'C:/Program Files/Ablaze Floorp/floorp.exe' }));
        await reopenApplication(app, { port: 19888, touchWindow: true }, options);
        assert.deepEqual(calls.at(-1)[1], ['--new-window', 'http://localhost:19888/?touch=1']);
        await reopenApplication(app, { port: 19888 }, { ...options, exists: () => false });
        assert.equal(defaults.length, 2);

        fs.writeFileSync(file, JSON.stringify({ mode: 'firefox', executable: 'floorp.exe' }));
        await assert.rejects(reopenApplication(app, { port: 19888 }, options), /絶対パス/);
    } finally {
        fs.rmSync(temp, { recursive: true, force: true });
    }
});
test('Browser preferences can reset an invalid file and retain the previous value after invalid input', () => {
    const temp = fs.mkdtempSync(path.join(tmpdir(), 'singroom-browser-settings-'));
    const app = path.join(temp, 'app');
    try {
        const file = path.join(temp, 'UserData/data/browser.json');
        assert.equal(readBrowserPreference(app), null);
        saveBrowserPreference(app, { mode: 'default' });
        assert.deepEqual(readBrowserPreference(app), { mode: 'default' });
        assert.throws(() => saveBrowserPreference(app, { mode: 'chromium', executable: 'chrome.exe' }));
        assert.deepEqual(readBrowserPreference(app), { mode: 'default' });
        fs.writeFileSync(file, 'invalid JSON');
        assert.throws(() => readBrowserPreference(app));
        saveBrowserPreference(app, { mode: 'auto' });
        assert.equal(readBrowserPreference(app), null);
    } finally {
        fs.rmSync(temp, { recursive: true, force: true });
    }
});
test('Source/video changes preserve saved or newly generated guide; only explicit removal clears it', () => {
    const original = {
        type: 'file',
        url: '/media/video.mp4',
        guideVocal: { type: 'file', url: '/media/guide.wav', name: '生成ボーカル', offset: 1 },
    };
    assert.deepEqual(
        guideForSave({ ...original, url: '/media/replaced.mp4' }),
        original.guideVocal,
    );
    assert.equal(guideForSave(original, { generated: '/media/new.wav' }).url, '/media/new.wav');
    assert.equal(guideForSave(original, { remove: true, generated: '/media/new.wav' }), null);
    assert.equal(mediaName(original.guideVocal), '生成ボーカル');
    const p = splitKaraoke({ ...original, id: 's', duration: 3, cues: [], notes: [] });
    assert.deepEqual(p.media.guideVocal, original.guideVocal);
});

test('Windows update completion uses the system notification sound without opening a window', () => {
    let command;
    let detached = false;
    const start = (...args) => {
        command = args;
        const child = new EventEmitter();
        child.unref = () => { detached = true; };
        return child;
    };
    notifyUpdateComplete({ platform: 'win32', start, quiet: true });
    assert.equal(command, undefined);
    notifyUpdateComplete({ platform: 'win32', start, quiet: false });
    assert.equal(command[0], 'powershell.exe');
    assert.match(command[1].at(-1), /SystemSounds\]::Asterisk\.Play/);
    assert.equal(command[2].windowsHide, true);
    assert.equal(detached, true);
});

test('Updated server notifies only after the previous updater commits this restart', async () => {
    const restarting = { state: 'restarting', version: '3.15.0', backup: 'current update' };
    const success = { ...restarting, state: 'success' };
    for (const [states, expected] of [
        [[restarting, null, restarting, success], 1],
        [[success], 0],
        [[restarting, { ...success, backup: 'unrelated update' }], 0],
        [[restarting, { ...restarting, state: 'error' }], 0],
    ]) {
        let notifications = 0;
        await watchUpdateCompletion('', restarting.version, {
            read: () => states.shift(),
            notify: () => notifications++,
            pause: async () => {},
        });
        assert.equal(notifications, expected);
    }
});
