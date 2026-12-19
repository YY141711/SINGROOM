import { isRowReset } from '../public/timeline-operations.js';
// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from './helpers/editor-vm.mjs';
import { readingEditorHTML, editCaptionReading } from '../public/caption-reading-editor.js';
import { CAPTION_PARTS, captionLanes } from '../public/caption-parts.js';
import { TimelineHistory } from '../public/timeline-edit-model.js';
import { splitKaraoke, joinKaraoke } from '../public/karaoke-data.js';
test('Inline reading changes preserve word times and dictionary reading, update phonetic text, and roundtrip', () => {
    const c = {
        text: '未来へ',
        start: 1,
        end: 3,
        words: [
            {
                surface: '未来',
                reading: 'みらい',
                dictionary_reading: 'みらい',
                start: 1,
                end: 2,
                mora: [{ text: 'み', start: 1, end: 2 }],
            },
            { surface: 'へ', reading: 'へ', start: 2, end: 3 },
        ],
    };
    const html = readingEditorHTML(c, 0);
    assert.match(html, /contenteditable="true"/);
    const edited = editCaptionReading(c, 'word', 0, 0, 'あした');
    assert.equal(edited.words[0].reading, 'あした');
    assert.equal(edited.words[0].dictionary_reading, 'みらい');
    assert.equal(edited.words[0].start, 1);
    assert.equal(edited.words[0].end, 2);
    assert.equal(edited.words[0].reading_source, 'manual');
    assert.equal(edited.words[0].alignment_text, 'あした');
    assert.equal(c.words[0].reading, 'みらい');
    const p = splitKaraoke({ cues: [edited], duration: 3 });
    assert.equal(joinKaraoke(p.lyrics, p.karaoke, p.pitch).cues[0].words[0].reading, 'あした');
});
test('Inline reading edits okurigana anchors and supports absent readings without unsafe HTML', () => {
    const c = { text: '歩いて', start: 0, end: 2, ruby: [{ text: '歩いて', reading: 'あるいて' }] };
    assert.equal(
        editCaptionReading(c, 'ruby', 0, 0, 'あゆ')
            .ruby.map((p) => p.reading || p.text)
            .join(''),
        'あゆいて',
    );
    const plain = { text: '未来へ', start: 0, end: 2 };
    assert.match(readingEditorHTML(plain, 3), /data-empty="true"/);
    assert.equal(
        editCaptionReading(plain, 'ruby', 0, 0, 'みらい')
            .ruby.map((p) => p.reading || p.text)
            .join(''),
        'みらいへ',
    );
    assert.ok(
        readingEditorHTML(
            { text: '未来', ruby: [{ text: '未来', reading: '<script>' }] },
            0,
        ).includes('&lt;'),
    );
    assert.throws(() => editCaptionReading(c, 'ruby', 0, 1, 'bad'));
});
test('Reading confirmation is reversible without changing chorus state or source text', () => {
    const c = {
            text: '運命',
            start: 0,
            end: 2,
            chorus: true,
            ruby: [{ text: '運命', reading: 'うんめい' }],
        },
        edited = editCaptionReading(c, 'ruby', 0, 0, 'さだめ'),
        h = new TimelineHistory(),
        before = { cues: [c], notes: [] },
        after = { cues: [edited], notes: [] };
    h.record(before, after);
    assert.equal(edited.chorus, true);
    assert.equal(h.undo(after).cues[0].ruby[0].reading, 'うんめい');
    assert.equal(h.redo(before).cues[0].ruby[0].reading, 'さだめ');
});
test('Non-red part colors provide readable white labels on timeline blocks', () => {
    const luminance = (color) => {
        const a = color
            .match(/\w\w/g)
            .map((x) => parseInt(x, 16) / 255)
            .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
        return a[0] * 0.2126 + a[1] * 0.7152 + a[2] * 0.0722;
    };
    for (const p of CAPTION_PARTS.filter((p) => p.id !== 'heart'))
        assert.ok(1.05 / (luminance(p.color.slice(1)) + 0.05) >= 4.5, p.name);
    assert.equal(CAPTION_PARTS[0].color, '#ff0000');
});
test('Context menu groups parts, category and lane, opens one panel, and applies choices to selection', () => {
    class El {
        constructor(tag) {
            this.tagName = tag;
            this.children = [];
            this.attrs = {};
            this.style = {};
            this.className = '';
            this.classList = {
                add: (c) => {
                    if (!this.className.split(' ').includes(c)) this.className += ' ' + c;
                },
                remove: (c) =>
                    (this.className = this.className
                        .split(' ')
                        .filter((x) => x !== c)
                        .join(' ')),
                contains: (c) => this.className.split(' ').includes(c),
                toggle: (c, v) => (v ? this.classList.add(c) : this.classList.remove(c)),
            };
        }
        append(...nodes) {
            for (const n of nodes) {
                n.parentElement = this;
                this.children.push(n);
            }
        }
        prepend(n) {
            n.parentElement = this;
            this.children.unshift(n);
        }
        setAttribute(k, v) {
            this.attrs[k] = v;
        }
        getAttribute(k) {
            return this.attrs[k];
        }
        getBoundingClientRect() {
            return { left: 0, top: 20, width: 700, height: 500 };
        }
        getClientRects() {
            return [{}];
        }
        focus() {}
        querySelectorAll(s) {
            const all = this.children.flatMap((c) => [c, ...c.querySelectorAll('*')]);
            if (s === '*') return all;
            if (s === '.timeline-submenu')
                return all.filter((c) => c.className.split(' ').includes('timeline-submenu'));
            return all.filter((c) => c.tagName === 'button' && !c.disabled);
        }
        querySelector(s) {
            if (s.startsWith('div '))
                return this.children.find((c) => c.tagName === 'div')?.querySelector(s.slice(4));
            return this.querySelectorAll(s)[0];
        }
    }
    const menu = new El('div'),
        dialog = new El('dialog'),
        cues = [{ text: 'テスト', start: 0, end: 2 }],
        notes = [{ start: 0, end: 2, midi: 60 }],
        ctx = {
            isRowReset,
            selected: { kind: 'cue', index: 0 },
            multi: [
                { kind: 'cue', index: 0 },
                { kind: 'note', index: 0 },
            ],
            cues,
            notes,
            clipboard: [],
            CAPTION_PARTS,
            captionLanes,
            menuTime: 0,
            document: { createElement: (t) => new El(t) },
            $: (id) => (id === 'timelineContext' ? menu : dialog),
            window: { innerHeight: 700 },
            updateHistory() {},
            draw() {},
            edit: (f) => f(),
            copySelection() {},
            pasteSelection() {},
            deleteSelection() {},
            addCue() {},
            choose() {},
            toast() {},
            structuredClone,
        };
    const text = fs.readFileSync(new URL('../public/timeline.js', import.meta.url), 'utf8');
    vm.runInNewContext(
        text.slice(text.indexOf('function itemPart('), text.indexOf('let typingBefore =')),
        ctx,
    );
    vm.runInNewContext(
        text.slice(text.indexOf('function showContext('), text.indexOf('const updateFields =')),
        ctx,
    );
    ctx.showContext(
        {
            target: { closest: () => ({ dataset: { kind: 'cue', index: '0' } }) },
            clientX: 100,
            clientY: 100,
        },
        1,
    );
    const groups = menu.children.filter((e) => e.className === 'timeline-submenu');
    assert.equal(groups.length, 3);
    assert.deepEqual(
        groups.map((g) => g.children[0].textContent),
        ['歌詞を追加', 'パートを変更', '表示位置を変更'],
    );
    const part = groups[1];
    part.children[0].onclick();
    assert.equal(part.children[0].attrs['aria-expanded'], 'true');
    part.children[1].children.find((b) => b.textContent.includes('青')).onclick();
    assert.equal(cues[0].part, 'spade');
    assert.equal(notes[0].part, 'spade');
    groups[2].children[0].onclick();
    assert.equal(part.children[0].attrs['aria-expanded'], 'false');
    part.children[0].onclick();
    part.children[1].children.find((b) => b.textContent.includes('コーラス')).onclick();
    assert.equal(cues[0].chorus, true);
    assert.equal(notes[0].chorus, true);
});
