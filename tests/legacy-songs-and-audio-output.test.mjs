// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { userMessage, selectOutput } from '../public/user-errors.js';
import { rubyHTML } from '../public/model.js';
import { renderRolling } from '../public/rolling-lyrics.js';
import { splitKaraoke, joinKaraoke } from '../public/karaoke-data.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from './helpers/editor-vm.mjs';
import { people, personMatches } from '../public/catalog.js';
import { readLibrary, writeLibrary } from '../data-store.mjs';
test('Already imported local song converts without losing metadata, lyrics, pitch or original media', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'singroom-import-preserve-'));
    try {
        fs.mkdirSync(path.join(root, 'data'));
        fs.mkdirSync(path.join(root, 'media'));
        fs.writeFileSync(path.join(root, 'media/imported.wav'), 'synthetic');
        const file = path.join(root, 'data/library.json'),
            song = {
                id: 'previous-import',
                title: '取り込み済み',
                duration: 2,
                type: 'file',
                url: '/media/imported.wav',
                notesMemo: 'クレジット',
                cues: [
                    { text: '未来', start: 0, end: 2, ruby: [{ text: '未来', reading: 'みらい' }] },
                ],
                notes: [{ start: 0, end: 2, midi: 60, lyric: 'み' }],
            };
        const library = {
            songs: [song],
            history: [{ songId: song.id }],
            settings: {},
            users: [{ id: 'guest' }],
        };
        fs.writeFileSync(file, JSON.stringify(library));
        writeLibrary(file, readLibrary(file));
        const s = readLibrary(file).songs[0];
        assert.equal(s.notesMemo, song.notesMemo);
        assert.equal(s.url, song.url);
        assert.equal(s.cues[0].ruby[0].reading, 'みらい');
        assert.equal(s.notes[0].lyric, 'み');
        assert.equal(readLibrary(file).history.length, 1);
        assert.equal(fs.readFileSync(path.join(root, 'media/imported.wav'), 'utf8'), 'synthetic');
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
test('Name pickers sit below fields, search reading, and select artist with reading', () => {
    const fields = Object.fromEntries(
        ['artist', 'lyricist', 'composer', 'artistReading'].map((k) => [
            k,
            {
                value: '',
                after(e) {
                    this.wrapper = e;
                },
                dispatchEvent() {},
            },
        ]),
    );
    const element = () => ({
        children: [],
        options: [],
        handlers: {},
        value: '',
        append(...nodes) {
            this.children.push(...nodes);
        },
        setAttribute(k, v) {
            this[k] = v;
        },
        replaceChildren(...nodes) {
            this.options = nodes;
        },
        add(o) {
            this.options.push(o);
        },
        addEventListener(k, f) {
            this.handlers[k] = f;
        },
    });
    const db = {
            songs: [
                {
                    artist: '候補歌手',
                    artistReading: 'こうほかしゅ',
                    lyricist: '作詞候補',
                    composer: '作曲候補',
                },
            ],
        },
        context = {
            db,
            people,
            personMatches,
            document: {
                querySelector: (s) => fields[/name="([^"]+)"/.exec(s)[1]],
                createElement: element,
            },
            $: () => ({ open: true }),
            Option: class {
                constructor(text, value) {
                    this.text = text;
                    this.value = value;
                }
            },
            MutationObserver: class {
                observe() {}
            },
            window: { addEventListener() {} },
            Event: class {},
        };
    vm.runInNewContext(
        fs
            .readFileSync(new URL('../public/people-pickers.js', import.meta.url), 'utf8')
            .replace(/^import[\s\S]*?;\r?\n/gm, ''),
        context,
    );
    for (const k of ['artist', 'lyricist', 'composer'])
        assert.equal(fields[k].wrapper.children.length, 2);
    const [search, select] = fields.artist.wrapper.children;
    search.value = 'こうほ';
    search.handlers.input();
    assert.equal(select.options.length, 2);
    select.value = select.options[1].value;
    select.handlers.change();
    assert.equal(fields.artist.value, '候補歌手');
    assert.equal(fields.artistReading.value, 'こうほかしゅ');
    search.value = '見つからない';
    search.handlers.input();
    assert.equal(select.disabled, true);
});
test('Missing output falls back to system default without stopping playback, warns once', async () => {
    const calls = [],
        notices = [];
    const ctx = {
        sinkId: 'previous',
        async setSinkId(id) {
            calls.push(id);
            if (id === 'missing') throw new DOMException('device not found', 'NotFoundError');
            this.sinkId = id;
        },
    };
    assert.equal(await selectOutput(ctx, 'missing', (m) => notices.push(m)), false);
    assert.deepEqual(calls, ['missing', '']);
    assert.match(notices[0], /標準/);
    await selectOutput(ctx, 'missing', (m) => notices.push(m));
    assert.equal(notices.length, 1);
    assert.equal(await selectOutput(ctx, 'new'), true);
    assert.equal(ctx.sinkId, 'new');
});
test('Device permission, network and disk failures have actionable messages; unknown errors survive', () => {
    assert.match(userMessage(new DOMException('denied', 'NotAllowedError')), /許可/);
    assert.match(userMessage('Failed to fetch'), /ネットワーク/);
    assert.match(userMessage('ENOSPC'), /空き容量/);
    assert.equal(userMessage('詳細な日本語エラー'), '詳細な日本語エラー');
});
test('Chorus omits ruby in both word and line rendering but preserves stored readings', () => {
    const cue = {
        text: '未来',
        ruby: [{ text: '未来', reading: 'みらい' }],
        chorus: true,
        start: 0,
        end: 2,
        words: [{ surface: '未来', reading: 'みらい', start: 0, end: 2 }],
    };
    assert.ok(!rubyHTML(cue).includes('<rt>'));
    const root = { innerHTML: '' };
    renderRolling(root, [cue], 1, true);
    assert.ok(!root.innerHTML.includes('<rt>'));
    const p = splitKaraoke({ cues: [cue], duration: 2 });
    const joined = joinKaraoke(p.lyrics, p.karaoke, p.pitch);
    assert.equal(joined.cues[0].words[0].reading, 'みらい');
    joined.cues[0].chorus = false;
    assert.ok(rubyHTML(joined.cues[0]).includes('<rt>'));
});
