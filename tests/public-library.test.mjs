// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validateOkm, splitKaraoke, joinKaraoke } from '../public/karaoke-data.js';
import { readLibrary, writeLibrary, prepareUserData } from '../data-store.mjs';
import { localFile, validateLocalSong } from '../local-content.mjs';
import { parseUstx } from '../local-formats.mjs';
import { parseCaptions } from '../public/model.js';
const song = () => ({
    id: 'synthetic',
    title: 'Generated test',
    type: 'file',
    url: '/media/test.wav',
    duration: 8,
    notes: [{ start: 1, end: 2, midi: 60, lyric: 'あ', part: 'heart' }],
    cues: [
        {
            text: '検証',
            start: 1,
            end: 3,
            section: 'verse',
            words: [
                {
                    surface: '検証',
                    reading: 'けんしょう',
                    dictionary_reading: 'けんしょう',
                    start: 1,
                    end: 3,
                    mora: [{ text: 'け', start: 1, end: 2 }],
                },
            ],
        },
        { text: '間奏', start: 3, end: 5, kind: 'interlude' },
        { text: '合声', start: 5, end: 7, chorus: true, part: 'spade', lineBreak: false },
    ],
    dataLicense: { name: 'CC0-1.0', author: 'Test author' },
});
const withTemp = async (fn) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'singroom-public-'));
    try {
        await fn(root);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
};
test('OKM strictly excludes text, readings, phoneme symbols and pitch at every level', () => {
    const p = splitKaraoke(song());
    assert.ok(!JSON.stringify(p.karaoke).includes('検証'));
    assert.ok(!JSON.stringify(p.karaoke).includes('けんしょう'));
    for (const mutate of [
        (m) => (m.lyrics = 'secret'),
        (m) => (m.lines[0].text = 'secret'),
        (m) => (m.tokens[0].surface = 'secret'),
        (m) => (m.tokens[0].mora[0].text = 'secret'),
        (m) => (m.notes = [60]),
        (m) => (m.tokens[0].midi = 60),
        (m) => (m.license.unknown = 'secret'),
    ]) {
        const m = structuredClone(p.karaoke);
        mutate(m);
        assert.throws(() => validateOkm(m));
    }
    assert.ok(!JSON.stringify(p.pitch).includes('あ'));
    assert.ok(!JSON.stringify(p.lyrics).includes('"start"'));
});
test('Local document, timings and pitch recombine without losing readings, roles or UST aliases', () => {
    const s = song(),
        p = splitKaraoke(s),
        r = joinKaraoke(p.lyrics, p.karaoke, p.pitch);
    assert.equal(r.cues[0].text, s.cues[0].text);
    assert.equal(r.cues[0].section, 'verse');
    assert.equal(r.cues[0].words[0].mora[0].text, 'け');
    assert.equal(r.cues[1].kind, 'interlude');
    assert.equal(r.cues[2].chorus, true);
    assert.equal(r.cues[2].part, 'spade');
    assert.equal(r.notes[0].lyric, 'あ');
    assert.deepEqual(r.dataLicense, s.dataLicense);
    assert.throws(() => joinKaraoke({ ...p.lyrics, lines: [] }, p.karaoke, p.pitch));
});
test('Unmatched timing remains nullable, invalid/duplicate intervals fail', () => {
    const s = song();
    s.cues[0].start = s.cues[0].end = null;
    s.cues[0].matched = false;
    const p = splitKaraoke(s);
    assert.equal(p.karaoke.lines[0].start, null);
    assert.equal(joinKaraoke(p.lyrics, p.karaoke, p.pitch).cues[0].matched, false);
    const m = structuredClone(p.karaoke);
    m.lines[0].end = 1;
    assert.throws(() => validateOkm(m));
    const x = structuredClone(p.karaoke);
    x.lines.push({ ...x.lines[0] });
    assert.throws(() => validateOkm(x));
});
test('Storage separates private content, preserves history and backs up original library', () =>
    withTemp((root) => {
        const file = path.join(root, 'data/library.json'),
            lib = {
                songs: [song()],
                settings: { latency: 123 },
                history: [{ id: 'h' }],
                users: [{ id: 'guest', name: 'ゲスト' }],
            };
        fs.mkdirSync(path.dirname(file));
        fs.writeFileSync(file, JSON.stringify(lib));
        writeLibrary(file, lib);
        const raw = JSON.parse(fs.readFileSync(file));
        assert.equal(raw.songs[0].cues, undefined);
        assert.equal(raw.songs[0].url, undefined);
        const dir = path.join(root, 'Songs/synthetic', raw.songs[0].localData.revision);
        assert.deepEqual(fs.readdirSync(dir).sort(), [
            'karaoke.okm',
            'lyrics.local',
            'media.local.json',
            'pitch.local',
        ]);
        assert.ok(!fs.readFileSync(path.join(dir, 'karaoke.okm'), 'utf8').includes('検証'));
        const round = readLibrary(file);
        assert.equal(round.songs[0].format, undefined);
        assert.equal(round.songs[0].cues[0].text, '検証');
        assert.equal(round.history[0].id, 'h');
        assert.equal(round.settings.latency, 123);
        writeLibrary(file, round);
        assert.equal(fs.readdirSync(path.join(root, 'Songs/synthetic')).length, 1);
        assert.equal(
            JSON.parse(fs.readFileSync(file + '.before-gpl')).songs[0].cues[0].text,
            '検証',
        );
    }));
test('Portable migration copies old content and never deletes or overwrites originals', () =>
    withTemp((root) => {
        const app = path.join(root, 'app');
        fs.mkdirSync(app);
        const saved = process.env.SINGROOM_USER_DATA;
        delete process.env.SINGROOM_USER_DATA;
        try {
            fs.mkdirSync(path.join(app, 'media'));
            fs.writeFileSync(path.join(app, 'media/keep.wav'), 'synthetic');
            const user = prepareUserData(app);
            assert.equal(user, path.join(root, 'UserData'));
            assert.equal(fs.readFileSync(path.join(user, 'media/keep.wav'), 'utf8'), 'synthetic');
            fs.writeFileSync(path.join(user, 'media/keep.wav'), 'modified');
            prepareUserData(app);
            assert.equal(fs.readFileSync(path.join(app, 'media/keep.wav'), 'utf8'), 'synthetic');
            assert.equal(fs.readFileSync(path.join(user, 'media/keep.wav'), 'utf8'), 'modified');
        } finally {
            if (saved === undefined) delete process.env.SINGROOM_USER_DATA;
            else process.env.SINGROOM_USER_DATA = saved;
        }
    }));
test('Network and traversal media references are rejected, local audio/video accepted', () =>
    withTemp((root) => {
        fs.mkdirSync(path.join(root, 'media'));
        fs.writeFileSync(path.join(root, 'media/test.wav'), 'synthetic');
        validateLocalSong(song(), root);
        assert.equal(localFile(root, '/media/test.wav'), path.join(root, 'media/test.wav'));
        for (const url of [
            'https://example.invalid/audio.wav',
            '/media/../secret.wav',
            '/media/%2e%2e/secret.wav',
            'file:///private.wav',
        ])
            assert.throws(() => localFile(root, url));
        assert.throws(() => validateLocalSong({ ...song(), type: 'youtube' }, root));
        assert.throws(() =>
            validateLocalSong(
                { ...song(), analysisSource: { type: 'youtube', url: 'https://example.invalid' } },
                root,
            ),
        );
    }));
test('USTX preserves VCV aliases, ignores breath markers and respects tempo changes', () => {
    const text =
        'resolution: 480\nbpm: 120\ntempos:\n  - {position: 480, bpm: 60}\nvoice_parts:\n  - position: 0\n    track_no: 0\n    notes:\n      - {position: 0, duration: 480, tone: 60, lyric: "aが"}\n      - {position: 480, duration: 480, tone: 62, lyric: "br"}\n      - {position: 960, duration: 240, tone: 64, lyric: "か"}\n';
    const notes = parseUstx(text)[0].notes;
    assert.equal(notes.length, 2);
    assert.equal(notes[0].lyric, 'aが');
    assert.equal(notes[1].start, 1.5);
    assert.equal(notes[1].end, 2);
    assert.throws(() => parseUstx('voice_parts: []\nvoice_parts: []'));
});
test('ASS and enhanced LRC import both ends for local timing', () => {
    const a = parseCaptions(
        '[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,{\\b1}synthetic\\Nline',
    );
    assert.deepEqual(a, [{ start: 1, end: 3, text: 'synthetic\nline' }]);
    const c = parseCaptions('[00:01]<00:01>A<00:02>B\n[00:03]C');
    assert.equal(c[0].words[0].end, 2);
    assert.equal(c[0].words[1].end, 3);
});
test('Migration resumes with an existing result directory and preserves destination edits', () =>
    withTemp((root) => {
        const app = path.join(root, 'app'),
            user = path.join(root, 'UserData');
        fs.mkdirSync(path.join(app, 'data'), { recursive: true });
        fs.mkdirSync(path.join(user, 'data'), { recursive: true });
        fs.writeFileSync(path.join(app, 'data/library.json'), 'original library');
        fs.writeFileSync(path.join(app, 'data/keep.json'), 'old');
        fs.writeFileSync(path.join(user, 'data/keep.json'), 'edited');
        fs.writeFileSync(path.join(user, 'data/update-result.json'), 'result');
        const saved = process.env.SINGROOM_USER_DATA;
        delete process.env.SINGROOM_USER_DATA;
        try {
            prepareUserData(app);
            assert.equal(
                fs.readFileSync(path.join(user, 'data/library.json'), 'utf8'),
                'original library',
            );
            assert.equal(fs.readFileSync(path.join(user, 'data/keep.json'), 'utf8'), 'edited');
            assert.equal(
                fs.readFileSync(path.join(app, 'data/library.json'), 'utf8'),
                'original library',
            );
        } finally {
            if (saved === undefined) delete process.env.SINGROOM_USER_DATA;
            else process.env.SINGROOM_USER_DATA = saved;
        }
    }));
test('Migration materializes internal model file links and rejects external links', (t) =>
    withTemp((root) => {
        const app = path.join(root, 'app'),
            models = path.join(app, 'models');
        fs.mkdirSync(models, { recursive: true });
        fs.writeFileSync(path.join(models, 'blob'), 'synthetic model');
        try {
            fs.symlinkSync(path.join(models, 'blob'), path.join(models, 'snapshot'));
        } catch (e) {
            if (e.code === 'EPERM') {
                t.skip('File symlinks require permission');
                return;
            }
            throw e;
        }
        const saved = process.env.SINGROOM_USER_DATA;
        delete process.env.SINGROOM_USER_DATA;
        try {
            const user = prepareUserData(app);
            assert.equal(fs.lstatSync(path.join(user, 'models/snapshot')).isSymbolicLink(), false);
            assert.equal(
                fs.readFileSync(path.join(user, 'models/snapshot'), 'utf8'),
                'synthetic model',
            );
            fs.rmSync(path.join(user, 'migration.json'));
            fs.writeFileSync(path.join(root, 'outside'), 'external');
            fs.symlinkSync(path.join(root, 'outside'), path.join(models, 'outside-link'));
            assert.throws(() => prepareUserData(app), /リンク/);
            assert.equal(fs.existsSync(path.join(user, 'models/outside-link')), false);
        } finally {
            if (saved === undefined) delete process.env.SINGROOM_USER_DATA;
            else process.env.SINGROOM_USER_DATA = saved;
        }
    }));

test('An unchanged song revision is reused for settings and history, including after reloading', () =>
    withTemp(root => {
        const index = path.join(root, 'data/library.json');
        const original = song();
        const stored = writeLibrary(index, { songs: [original], settings: {}, history: [] });
        const folder = path.join(root, 'Songs', original.id, stored.songs[0].localData.revision);
        const parts = fs.readdirSync(folder).map(name => path.join(folder, name));
        const timestamp = new Date('2000-01-01T00:00:00Z');
        for (const file of parts) fs.utimesSync(file, timestamp, timestamp);
        const edited = readLibrary(index);
        edited.settings.volume = 0.4;
        edited.history.push({ songId: original.id });
        assert.equal(writeLibrary(index, edited).songs[0].localData.revision,
            stored.songs[0].localData.revision);
        assert.ok(parts.every(file => fs.statSync(file).mtimeMs === timestamp.valueOf()));
        edited.songs[0].notes[0].midi = 62;
        writeLibrary(index, edited);
        assert.equal(readLibrary(index).songs[0].notes[0].midi, 62);
        assert.ok(parts.every(file => fs.statSync(file).mtimeMs === timestamp.valueOf()));
    }));
