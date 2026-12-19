import { t as uiText } from './i18n.js';
import { confirmMenu } from './menu-ui.js';
import { mergeGeneratedMelody } from './melody-reference.js';
import { registerDialogState } from './dialog-dirty.js';
// SPDX-License-Identifier: GPL-3.0-only
import './people-pickers.js';
import { requestGenreDelete } from './genre-settings.js';
import { showFileChoices, showGeneratedGuide } from './file-choices.js';
import { guideForSave, restoreSeparatedVideo, visualForPlayback } from './editor-media.js';
import { editedLyricsText } from './timeline-tools-model.js';
import { captionWithRuby } from './caption-edit.js';
import { rubyHTML } from './model.js';
import { validateOkm, splitKaraoke, joinKaraoke } from './karaoke-data.js';
import { cleanMidiOverlaps } from './midi-model.js';
import { durationLabel } from './song-info-model.js';
import { configureTimeline, openTimeline } from './timeline.js';
import { runJob } from './analysis-jobs.js';
import { shiftTiming } from './alignment-model.js';
import { exportSong } from './okm-ui.js';
import { runAlignment, resetAlignmentUI, alignmentChanged } from './alignment-ui.js';
import { hasTimes, wordsRuby } from './alignment-model.js';
import { $, db, api, change, toast } from './shared.js';
import {
    allGenres,
    GENRES,
    genreOf,
    parseTags,
    knownTags,
    tagChoices,
    people,
    personMatches,
    personKey,
} from './catalog.js';
import { parseUST } from './engine.js';
import { melodyTracks } from './melody-import.js';
import { esc, parseCaptions, validateCues } from './model.js';
let deletedCue = null,
    alignmentMetadata = null,
    generatedScore = null,
    analysisJob = null,
    editorSerial = 0;
let generatedVocal = null,
    generatedInstrumental = null,
    generatedOrigin = null;
let melodyOriginal = [],
    pitchAnalysis = null,
    referenceRevision = 0,
    referenceLoading = Promise.resolve();
let original = null,
    acceptedScoreFile = null,
    sourceTrack = null,
    pendingScore = null,
    tracks = [],
    cues = [],
    resetConfirmation = false,
    plainUnstamped = false;
const form = $('songForm'),
    field = (n) => form.elements.namedItem(n);
const uploadCache = new WeakMap();
const num = (id) => Number($(id).value) || 0;
export function openEditor(song = null) {
    if (song) song = restoreSeparatedVideo(song);
    editorSerial++;
    generatedScore = null;
    generatedVocal = null;
    generatedInstrumental = song?.instrumentalSource?.url || null;
    generatedOrigin = null;
    $('instrumentalPreview').pause();
    $('instrumentalPreview').removeAttribute('src');
    $('instrumentalOptions').hidden = !generatedInstrumental;
    if (generatedInstrumental) $('instrumentalPreview').src = generatedInstrumental;
    $('vocalPreview').pause();
    $('vocalPreview').hidden = !song?.guideVocal?.url;
    if (song?.guideVocal?.url) $('vocalPreview').src = song.guideVocal.url;
    else $('vocalPreview').removeAttribute('src');
    $('originalVocalPreview').pause();
    $('originalVocalPreview').removeAttribute('src');
    $('originalVocalPreview').hidden = $('vocalCompareLabel').hidden = true;
    $('generatedMidi').hidden = true;
    $('melodyStatus').textContent = '';
    original = song ? structuredClone(song) : null;
    pitchAnalysis = structuredClone(song?.pitchAnalysis || null);
    $('melodyAlternative').hidden = true;
    $('melodyProtected').textContent = '';
    $('melodyCurve').hidden = !pitchAnalysis?.url;
    if (pitchAnalysis?.url) $('melodyCurve').href = pitchAnalysis.url;
    deletedCue = null;
    form.reset();
    acceptedScoreFile = pendingScore = null;
    updateMelodyInput();
    tracks = [];
    melodyOriginal = structuredClone(
        song?.melodyOriginal?.length ? song.melodyOriginal : song?.notes || [],
    );
    referenceRevision = 0;
    referenceLoading = loadReference(song);
    showFileChoices(song);
    $('vocalSourceType').value = song?.vocalAnalysisSource?.type === 'file' ? 'file' : 'lyrics';
    $('vocalSourceCurrent').textContent = song?.vocalAnalysisSource
        ? uiText('editor.3ada34e17453') + song.vocalAnalysisSource.url
        : '';
    vocalSourceFields();
    cues = structuredClone(song?.cues || parseCaptions(song?.lyricText)).map((c) => ({
        ...c,
        text: c.rubySource || c.text,
    }));
    resetConfirmation = false;
    plainUnstamped = false;
    alignmentMetadata = song?.alignment || null;
    for (const [id, key] of [
        ['dataLicenseName', 'name'],
        ['dataLicenseAuthor', 'author'],
        ['dataLicenseUrl', 'url'],
    ])
        $(id).value = song?.dataLicense?.[key] || '';
    $('songMemo').value = song?.notesMemo || '';
    $('songDuration').value = song?.duration || '';
    $('durationManual').checked = Boolean(song?.durationManual);
    $('songDuration').disabled = !$('durationManual').checked;
    $('versionLabel').value = song?.versionLabel || '';
    $('originalSong').innerHTML =
        uiText('editor.d74bf5674802') +
        db.songs
            .filter((s) => s.id !== song?.id && !s.originalSongId)
            .map(
                (s) =>
                    '<option value="' +
                    esc(s.id) +
                    '">' +
                    esc(s.title + ' / ' + (s.artist || '')) +
                    '</option>',
            )
            .join('');
    $('originalSong').value = song?.originalSongId || '';
    $('mediaInfoStatus').textContent = '';
    $('newSongTools').hidden = Boolean(song);
    $('editMaintenance').hidden = !song;
    $('editMaintenance').open = true;
    $('analysisType').value = song?.analysisSource?.type === 'file' ? 'file' : 'same';
    $('analysisCurrent').textContent = song?.analysisSource
        ? uiText('editor.86564ae4d61d') + song.analysisSource.url
        : '';
    analysisFields();
    $('furigana').checked = song?.furigana !== false;
    $('editHeading').textContent = song
        ? uiText('editor.db85ab21ccb0')
        : uiText('editor.d5be0d2a4065');
    $('addError').textContent = '';
    $('providerStatus').textContent = '';
    for (const k of [
        'title',
        'artist',
        'titleReading',
        'artistReading',
        'lyricist',
        'composer',
        'year',
    ])
        field(k).value = song?.[k] || '';
    $('sourceType').value = 'file';
    $('sourceCurrent').textContent = song ? uiText('editor.06943b7da823') + song.url : '';
    $('visualType').value = ['same', 'file', 'background'].includes(song?.visual?.type)
        ? song.visual.type
        : 'same';
    $('visualOffset').value = song?.visual?.offset || 0;
    const categoryRequest = editorSerial;
    api('/api/assets')
        .then((d) => {
            if (categoryRequest !== editorSerial) return;
            $('category').innerHTML = d.categories
                .map((c) => '<option>' + esc(c.name) + '</option>')
                .join('');
            $('category').value = song?.category || uiText('editor.775f63691afe');
        })
        .catch((e) => toast(e.message));
    $('category').value = song?.category || uiText('editor.775f63691afe');
    $('scoreOffset').value = song?.scoreOffset || 0;
    $('vocalStart').value = song?.vocalStart ?? '';
    $('vocalEnd').value = song?.vocalEnd ?? '';
    $('track').innerHTML =
        '<option value="">' +
        (song?.notes?.length
            ? uiText('editor.3e68b2115f69') + song.notes.length + uiText('editor.4aed2e487064')
            : uiText('editor.f76d8fcaf63a')) +
        '</option>';
    $('lyricMode').value = song?.lyricMode || (cues.length ? 'custom' : 'off');
    cues = cues.map((c) => shiftTiming(c, song?.lyricScale || 1, song?.lyricOffset || 0));
    $('lyricText').value = song?.lyricText ?? cues.map((c) => c.text).join('\n');
    $('editedLyricsPanel').hidden = true;
    $('editedLyricsToggle').setAttribute('aria-expanded', 'false');
    refreshEditorGenres(genreOf(song || {}));
    $('editorGenreName').value = '';
    $('tagSearch').value = '';
    $('songTags').value = parseTags(song?.tags).join(', ');
    renderTagSuggestions();
    sourceFields();
    providerFields();
    renderCues();
    resetAlignmentUI(editorAlignmentConfig());
    $('addDialog').showModal();
    if (
        original?.scoreSource?.url &&
        /\.ust$/i.test(original.scoreSource.url) &&
        original.notes?.some((n) => n.lyric === undefined)
    ) {
        const request = editorSerial;
        fetch(original.scoreSource.url)
            .then((r) => r.arrayBuffer())
            .then((buffer) => {
                if (request !== editorSerial) return;
                const ns = parseUST(buffer)[0].notes;
                if (ns.length === original.notes.length)
                    original.notes = original.notes.map((n, i) => ({
                        ...n,
                        lyric: ns[i].lyric,
                        tempo: ns[i].tempo,
                        lengthTicks: ns[i].lengthTicks,
                    }));
            })
            .catch(() => toast(uiText('editor.85aa2b9c2a81')));
    }
}

function sourceFields() {
    $('fileLabel').hidden = false;
    $('visualFileLabel').hidden = $('visualType').value !== 'file';
}
function providerFields() {
    $('lyricFile').hidden = $('lyricProvider').value !== 'file';
    $('fetchLyrics').hidden = $('lyricProvider').value === 'paste';
}
$('sourceType').onchange = sourceFields;
$('visualType').onchange = sourceFields;
$('lyricProvider').onchange = providerFields;
$('makeReadings').onclick = async () => {
    const d = await api(
        '/api/readings?title=' +
            encodeURIComponent(field('title').value) +
            '&artist=' +
            encodeURIComponent(field('artist').value),
    );
    if (!d.readingAvailable) return toast(uiText('editor.daae981a41be'));
    field('titleReading').value = d.titleReading;
    field('artistReading').value = d.artistReading;
    toast(uiText('editor.da5b26d1cc8d'));
};
$('scoreFile').onchange = async () => {
    const f = $('scoreFile').files[0];
    if (!f) return;
    const token = (pendingScore = Symbol());
    const current = () => pendingScore === token && $('addDialog').open;
    try {
        const b = await f.arrayBuffer();
        if (!current()) return;
        const incoming = await melodyTracks(b, f.name, (text) =>
            api('/api/import/ustx', {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain' },
                body: text,
            }),
        );
        if (!current()) return;
        if (!incoming.length) throw Error(uiText('editor.383434e096ac'));
        referenceRevision++;
        tracks = incoming;
        acceptedScoreFile = f;
        sourceTrack = { trackIndex: 0, trackName: incoming[0].name };
        generatedScore = null;
        $('removeScore').checked = false;
        pitchAnalysis = null;
        $('melodyCurve').hidden = true;
        melodyOriginal = tracks[0].notes.map((n) => ({
            ...n,
            start: n.start + num('scoreOffset'),
            end: n.end + num('scoreOffset'),
        }));
        $('track').innerHTML = tracks
            .map(
                (t, i) =>
                    '<option value="' +
                    i +
                    '">' +
                    esc(t.name) +
                    ' · ' +
                    t.notes.length +
                    uiText('editor.21e795c44ae0'),
            )
            .join('');
    } catch (e) {
        if (!current()) return;
        const previous = new DataTransfer();
        if (acceptedScoreFile) previous.items.add(acceptedScoreFile);
        $('scoreFile').files = previous.files;
        $('scoreFile').dispatchEvent(new Event('input', { bubbles: true }));
        toast(e.message);
    } finally {
        if (current()) pendingScore = null;
    }
};
function setLyrics(text, source) {
    alignmentChanged();
    alignmentMetadata = null;
    deletedCue = null;
    $('lyricText').value = text;
    const parsed = parseCaptions(text);
    plainUnstamped = !parsed.length;
    cues = parsed.length
        ? parsed
        : text
              .split(/\r?\n/)
              .map((s) => s.trim())
              .filter(Boolean)
              .map((s, i) => ({
                  start: i * 5,
                  end: (i + 1) * 5,
                  text: s,
                  timing_source: 'placeholder',
              }));
    $('lyricMode').value = 'custom';
    $('providerStatus').textContent =
        (source || '') +
        (plainUnstamped ? uiText('editor.43055ecfe795') : uiText('editor.1f7cb2655d4c'));
    $('alignUseAnchors').checked = !plainUnstamped;
    renderCues();
}
$('applyLyrics').onclick = () => setLyrics($('lyricText').value, uiText('editor.af76d62610c1'));
$('fetchLyrics').onclick = async () => {
    try {
        const f = $('lyricFile').files[0];
        if (!f) throw Error(uiText('editor.3ccfc8160c0e'));
        setLyrics(await f.text(), f.name);
    } catch (e) {
        toast(e.message);
    }
};
function renderCues() {
    $('editedLyricsText').value = editedLyricsText(cues);
}
$('editedLyricsToggle').onclick = () => {
    const open = $('editedLyricsPanel').hidden;
    $('editedLyricsPanel').hidden = !open;
    $('editedLyricsToggle').setAttribute('aria-expanded', String(open));
    $('editedLyricsToggle').textContent = open
        ? uiText('editor.13dc02f1ef12')
        : uiText('editor.e8eeeb480fe4');
    renderCues();
};
function editorAlignmentConfig() {
    return {
        cues: () => cues.filter((c) => c.kind !== 'line-reset'),
        scale: () => 1,
        offset: () => 0,
        source: getAnalysisSource,
        vocals: () => generatedVocal || original?.guideVocal?.url || null,
        metadata: () => alignmentMetadata,
        apply: (result) => {
            cues = [...result.lines, ...cues.filter((c) => c.kind === 'line-reset')].sort(
                (a, b) => a.start - b.start,
            );
            alignmentMetadata = result.metadata;
            plainUnstamped = false;
            $('lyricMode').value = 'custom';
            renderCues();
        },
    };
}
async function upload(file) {
    if (!uploadCache.has(file))
        uploadCache.set(
            file,
            (
                await api('/api/upload?name=' + encodeURIComponent(file.name), {
                    method: 'POST',
                    body: file,
                })
            ).url,
        );
    return uploadCache.get(file);
}
function analysisFields() {
    $('analysisFileLabel').hidden = $('analysisType').value !== 'file';
}
$('analysisType').onchange = analysisFields;
async function getAnalysisSource() {
    if ($('analysisType').value === 'same') return getSource();
    const f = $('alignmentAudio').files[0];
    if (f) return { type: 'file', url: await upload(f) };
    if (original?.analysisSource?.type === 'file') return structuredClone(original.analysisSource);
    throw Error(uiText('editor.2281e8c8d0e9'));
}
$('editorExport').onclick = () => {
    if (original) exportSong(original);
};
$('editorDelete').onclick = async () => {
    if (original && confirm('「' + original.title + uiText('editor.05ef45f866f4'))) {
        await change('deleteSong', { id: original.id });
        $('addDialog').close();
        toast(uiText('editor.c74a40ae8d28'));
    }
};
function vocalSourceFields() {
    $('vocalSourceFileLabel').hidden = $('vocalSourceType').value !== 'file';
}
$('vocalSourceType').onchange = vocalSourceFields;
async function getVocalSource() {
    const type = $('vocalSourceType').value;
    if (type === 'lyrics') return getAnalysisSource();
    if (type === 'same') return getSource();
    const f = $('vocalSourceFile').files[0];
    if (f) return { type: 'file', url: await upload(f) };
    if (original?.vocalAnalysisSource?.type === 'file')
        return structuredClone(original.vocalAnalysisSource);
    throw Error(uiText('editor.40e04e5c2594'));
}
async function getSource() {
    const f = $('songFile').files[0];
    if (f) return { type: 'file', url: await upload(f), sourceName: f.name };
    if (original?.type === 'file') return { type: 'file', url: original.url };
    throw Error(uiText('editor.1e30284e0204'));
}
form.onsubmit = async (e) => {
    e.preventDefault();
    if (pendingScore) return toast(uiText('editor.waitScore'));
    const button = e.submitter;
    button.disabled = true;
    $('addError').textContent = '';
    try {
        const scale = 1;
        if ($('lyricMode').value === 'custom') {
            validateCues(cues);
            if (!cues.length) throw Error(uiText('editor.a4978c8588f7'));
            if (plainUnstamped && !confirm(uiText('editor.95d4eaed774f'))) return;
        }
        let source = await getSource();
        const playbackOriginal = structuredClone(source);
        if ($('useInstrumental').checked) {
            if (!generatedInstrumental) throw Error(uiText('editor.137dd349925b'));
            source = { type: 'file', url: generatedInstrumental };
        }
        const visual = visualForPlayback(
            { type: $('visualType').value, offset: num('visualOffset') },
            playbackOriginal,
            source,
        );
        if (visual.type === 'file') {
            const f = $('visualFile').files[0];
            visual.url = f
                ? await upload(f)
                : original?.visual?.type === 'file'
                  ? original.visual.url
                  : visual.url;
            visual.name = f?.name || visual.name || original?.visual?.name;
            if (!visual.url) throw Error(uiText('editor.626550c7a874'));
        }
        const offset = num('scoreOffset');
        let notes = [];
        if (!$('removeScore').checked) {
            const raw = tracks[Number($('track').value)]?.notes;
            if (raw && tracks.length)
                notes = raw.map((n) => ({ ...n, start: n.start + offset, end: n.end + offset }));
            else
                notes = (original?.notes || []).map((n) => ({
                    ...n,
                    start: n.start + offset - (original?.scoreOffset || 0),
                    end: n.end + offset - (original?.scoreOffset || 0),
                }));
        }
        const repaired = cleanMidiOverlaps(notes);
        notes = repaired.notes;
        if (repaired.repairs.length)
            toast(
                uiText('editor.510d7b887e41') +
                    repaired.repairs.length +
                    uiText('editor.d1433dd8f851'),
            );
        const s = {
            ...original,
            genre: $('songGenre').value,
            tags: parseTags($('songTags').value),
            id: original?.id || crypto.randomUUID(),
            ...source,
            visual,
            notes,
            scoreOffset: offset,
            category: $('category').value,
            cues: structuredClone(cues),
            alignment: alignmentMetadata,
            lyrics_schema_version: 1,
            lyricText: $('lyricText').value,
            melodyOriginal: structuredClone(melodyOriginal),
            pitchAnalysis,
            lyricMode: $('lyricMode').value,
            lyricOffset: 0,
            lyricScale: scale,
            vocalStart: $('vocalStart').value === '' ? null : num('vocalStart'),
            vocalEnd: $('vocalEnd').value === '' ? null : num('vocalEnd'),
            confirmedIds: resetConfirmation ? [] : original?.confirmedIds || [],
        };
        s.dataLicense = {
            name: $('dataLicenseName').value,
            author: $('dataLicenseAuthor').value,
            url: $('dataLicenseUrl').value,
        };
        s.notesMemo = $('songMemo').value;
        s.durationManual = $('durationManual').checked;
        s.duration = Math.max(0, Math.min(86400, num('songDuration')));
        if (!s.durationManual && (!s.duration || source.url !== original?.url)) {
            try {
                s.duration = await sourceDuration(source);
            } catch {
                toast(uiText('editor.88a97bd6fc56'));
                if (source.url !== original?.url) s.duration = 0;
            }
        }
        s.versionLabel = $('versionLabel').value.trim();
        s.originalSongId = $('originalSong').value || null;
        const parent = db.songs.find((p) => p.id === s.originalSongId);
        s.originalSong = parent
            ? { title: parent.title, artist: parent.artist || '' }
            : original?.originalSongId
              ? null
              : original?.originalSong || null;
        s.guideVocal = guideForSave(original, {
            remove: $('removeGuideVocal').checked,
            replacement: $('guideVocalFile').files[0]
                ? {
                      type: 'file',
                      url: await upload($('guideVocalFile').files[0]),
                      name: $('guideVocalFile').files[0].name,
                  }
                : null,
            generated: generatedVocal,
        });
        s.subtitleLayout = original?.subtitleLayout || { x: 50, bottom: 3 };
        s.analysisSource = $('analysisType').value === 'same' ? null : await getAnalysisSource();
        s.vocalAnalysisSource =
            $('vocalSourceType').value === 'lyrics'
                ? null
                : $('vocalSourceType').value === 'same'
                  ? playbackOriginal
                  : await getVocalSource();
        if (generatedInstrumental)
            s.instrumentalSource = { type: 'file', url: generatedInstrumental };
        if ($('useInstrumental').checked) {
            s.vocalAnalysisSource ||= generatedOrigin || s.analysisSource || playbackOriginal;
            if (!s.analysisSource) s.analysisSource = generatedOrigin || playbackOriginal;
        }
        s.createdAt = original?.createdAt || (original ? undefined : new Date().toISOString());
        delete s.youtubeKeyMode;
        delete s.youtubeAudio;
        delete s.videoId;
        if (s.vocalStart !== null && s.vocalEnd !== null && s.vocalEnd <= s.vocalStart)
            throw Error(uiText('editor.46e62678f844'));
        for (const k of [
            'title',
            'artist',
            'titleReading',
            'artistReading',
            'composer',
            'lyricist',
            'year',
        ])
            s[k] = field(k).value.trim();
        if (!s.titleReading || !s.artistReading) {
            const r = await api(
                '/api/readings?title=' +
                    encodeURIComponent(s.title) +
                    '&artist=' +
                    encodeURIComponent(s.artist),
            );
            s.titleReading ||= r.titleReading;
            s.artistReading ||= r.artistReading;
        }
        if (generatedScore) s.scoreSource = generatedScore;
        if ($('removeScore').checked) s.scoreSource = null;
        else if (acceptedScoreFile) {
            const f = acceptedScoreFile;
            s.scoreSource = { url: await upload(f), name: f.name, ...sourceTrack };
        }
        s.furigana = $('furigana').checked;
        if (s.cues.length) {
            const pending = s.cues.filter(
                (c) =>
                    c.kind !== 'line-reset' &&
                    !c.words?.length &&
                    c.ruby?.map((p) => p.text).join('') !== c.text,
            );
            if (pending.length) {
                const annotated = await api('/api/ruby', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ texts: pending.map((c) => c.text) }),
                });
                pending.forEach((c, i) => Object.assign(c, annotated[i], { rubySource: c.text }));
            }
            for (const c of s.cues)
                if (c.words?.length) {
                    c.ruby = wordsRuby(c);
                    delete c.rubySource;
                }
        }
        delete s._lyrics;
        await change('song', { song: s });
        $('addDialog').close();
        toast(uiText('editor.46f56d893822'));
    } catch (err) {
        $('addError').textContent = err.message;
    } finally {
        button.disabled = false;
    }
};
$('addDialog').addEventListener('close', () => {
    acceptedScoreFile = pendingScore = null;
    $('vocalPreview').pause();
    $('originalVocalPreview').pause();
    $('instrumentalPreview').pause();
    editorSerial++;
});
let selectedRole = 'artist';
function renderTagSuggestions() {
    const current = new Set(parseTags($('songTags').value).map(personKey)),
        query = $('tagSearch').value;
    const choices = tagChoices(db, query);
    $('tagSuggestionHeading').textContent = query.trim()
        ? uiText('editor.060ac496ae2a')
        : uiText('editor.2c0592a821e4');
    $('tagSuggestions').innerHTML =
        choices
            .map(
                (name) =>
                    '<button type="button" data-add-tag="' +
                    esc(name) +
                    '" ' +
                    (current.has(personKey(name)) ? 'disabled' : '') +
                    '>#' +
                    esc(name) +
                    '</button>',
            )
            .join('') ||
        '<span class="muted">' +
            (query.trim() ? uiText('editor.5a18d0d35853') : uiText('editor.a048d655a7a1')) +
            '</span>';
}
$('tagSearch').oninput = renderTagSuggestions;
function refreshEditorGenres(value = $('songGenre').value) {
    const genres = allGenres(db);
    $('songGenre').innerHTML = genres.map((g) => '<option>' + esc(g) + '</option>').join('');
    $('songGenre').value = genres.includes(value) ? value : uiText('editor.f13156650ea4');
    $('editorGenreDelete').disabled = GENRES.includes($('songGenre').value);
}
$('songGenre').onchange = () => {
    $('editorGenreDelete').disabled = GENRES.includes($('songGenre').value);
};
$('editorGenreAdd').onclick = async () => {
    const button = $('editorGenreAdd');
    button.disabled = true;
    try {
        const name = $('editorGenreName').value.trim();
        await change('addGenre', { name });
        refreshEditorGenres(name);
        $('editorGenreName').value = '';
        toast(uiText('editor.c4b1afc1ae4b'));
    } catch (e) {
        toast(e.message);
    } finally {
        button.disabled = false;
    }
};
$('editorGenreDelete').onclick = () => {
    const name = $('songGenre').value;
    if (!GENRES.includes(name)) requestGenreDelete(name);
};
window.addEventListener('librarychange', () => {
    if ($('addDialog').open) {
        refreshEditorGenres();
        renderTagSuggestions();
    }
});
$('songTags').addEventListener('input', renderTagSuggestions);
$('tagSuggestions').onclick = (e) => {
    const b = e.target.closest('[data-add-tag]');
    if (!b) return;
    $('songTags').value = parseTags([...parseTags($('songTags').value), b.dataset.addTag]).join(
        ', ',
    );
    renderTagSuggestions();
};

function editingNotes() {
    const offset = num('scoreOffset');
    const raw = tracks[Number($('track').value)]?.notes;
    return raw
        ? raw.map((n) => ({ ...n, start: n.start + offset, end: n.end + offset }))
        : (original?.notes || []).map((n) => ({
              ...n,
              start: n.start + offset - (original?.scoreOffset || 0),
              end: n.end + offset - (original?.scoreOffset || 0),
          }));
}
function setNotes(notes, keepSource = false) {
    pendingScore = null;
    if (!keepSource) {
        acceptedScoreFile = null;
        $('scoreFile').value = '';
        $('scoreFile').dispatchEvent(new Event('input', { bubbles: true }));
    }
    tracks = [{ name: uiText('editor.6327697702c7'), notes }];
    $('scoreOffset').value = 0;
    $('track').innerHTML =
        uiText('editor.6b3ad17797d0') + notes.length + uiText('editor.21e795c44ae0');
    $('track').value = '0';
    $('removeScore').checked = false;
}
async function getTimelineVisual(accompaniment) {
    const type = $('visualType').value;
    if (type === 'file') {
        const f = $('visualFile').files[0],
            url = f
                ? await upload(f)
                : original?.visual?.type === 'file'
                  ? original.visual.url
                  : null;
        return url ? { url, offset: num('visualOffset'), loop: false } : null;
    }
    if (type === 'same') {
        const source = await accompaniment();
        if (/\.(mp4|webm)$/i.test(source.url)) return { url: source.url, offset: 0, loop: false };
    }
    const choices = await api('/api/backgrounds'),
        item = choices.find((b) => b.category === $('category').value);
    return item ? { url: item.url, loop: true, offset: 0 } : null;
}
configureTimeline({
    duration: () => num('songDuration'),
    source: getAnalysisSource,
    playback: getSource,
    vocals: () => generatedVocal || original?.guideVocal?.url || null,
    visual: getTimelineVisual,
    notes: editingNotes,
    reference: () => melodyOriginal,
    metadata: () => alignmentMetadata,
    alignmentConfig: editorAlignmentConfig,
    cues: () => cues,
    apply: (ns, cs, ref, metadata) => {
        const replaced = ref && JSON.stringify(ref) !== JSON.stringify(melodyOriginal);
        if (replaced) {
            pitchAnalysis = null;
            $('melodyCurve').hidden = true;
        }
        setNotes(ns, !replaced);
        if (replaced) generatedScore = { generated: true };
        cues = cs;
        melodyOriginal = structuredClone(ref || melodyOriginal);
        alignmentMetadata = metadata === undefined ? alignmentMetadata : metadata;
        plainUnstamped = false;
        alignmentChanged();
        renderCues();
    },
});
const openPreview = async () => {
    const token = editorSerial;
    await referenceLoading;
    if (token === editorSerial && $('addDialog').open && !$('timelineDialog').open)
        await openTimeline();
};
$('openTimeline').onclick = $('openLyricsTimeline').onclick = openPreview;
$('generateRuby').onclick = async () => {
    await openPreview();
    if ($('timelineDialog').open) runAlignment('tokenize');
};
$('timelineRubyGenerate').onclick = () => runAlignment('tokenize');
async function vocalAnalysis(operation) {
    if (analysisJob) return toast(uiText('editor.57cb1ee5fac7'));
    const experimentalBoundaries =
        operation === 'melody' && $('melodyBoundaryMethod').value === 'experimental';
    if (
        operation === 'melody' &&
        editingNotes().length &&
        !$('preserveManualMelody').checked &&
        !(await confirmMenu(uiText('precision.replaceConfirm')))
    )
        return;
    const session = editorSerial;
    $('separateVocals').disabled = $('extractMelody').disabled = true;
    $('cancelMelody').hidden = false;
    try {
        const source = await getVocalSource();
        const result = await runJob(
            {
                operation,
                source,
                lead_focus: $('leadFocus').checked,
                device: $('alignDevice').value,
                threshold: Number($('melodyThreshold').value),
                melody_engine: $('melodyEngine').value,
                ...(experimentalBoundaries ? { melody_boundaries: 'experimental' } : {}),
                input_mode: $('melodyInputMode').value,
                compare_original: $('melodyCompareOriginal').checked,
                analysis_range:
                    $('melodyRangeStart').value !== '' || $('melodyRangeEnd').value !== ''
                        ? {
                              start:
                                  $('melodyRangeStart').value === ''
                                      ? NaN
                                      : Number($('melodyRangeStart').value),
                              end:
                                  $('melodyRangeEnd').value === ''
                                      ? NaN
                                      : Number($('melodyRangeEnd').value),
                          }
                        : null,
            },
            (j) => ($('melodyStatus').textContent = j.message),
            (id) => (analysisJob = id),
        );
        if (session !== editorSerial) return;
        generatedOrigin = source;
        if (result.instrumental_url) generatedInstrumental = result.instrumental_url;
        $('instrumentalOptions').hidden = !generatedInstrumental;
        if (generatedInstrumental) $('instrumentalPreview').src = generatedInstrumental;
        if (result.has_separated_vocals !== false) {
            generatedVocal = result.vocals_url;
            showGeneratedGuide(generatedVocal);
        }
        $('alignVocalStatus').textContent = uiText('editor.b1d06fc190b7');
        $('vocalPreview').src = result.vocals_url;
        $('vocalPreview').hidden = false;
        $('originalVocalPreview').hidden = $('vocalCompareLabel').hidden = !$('leadFocus').checked;
        if (result.original_vocals_url) $('originalVocalPreview').src = result.original_vocals_url;
        if (result.notes) {
            applyGeneratedMelody(result);
            $('melodyAlternative').hidden = !result.alternative;
            $('melodyAlternative').onclick = () => {
                applyGeneratedMelody(result.alternative);
                $('melodyAlternative').hidden = true;
                $('melodyStatus').textContent = uiText('precision.originalSelected');
            };
        }
        $('melodyStatus').textContent =
            (result.notes
                ? result.notes.length + uiText('editor.91c9e19743dc')
                : uiText('editor.3f1ccca9875b')) +
            uiText('editor.982b77d9aa01') +
            result.device +
            (result.metadata?.lead_focus && !result.metadata.lead_applied
                ? uiText('editor.2a4aa646de4b')
                : '') +
            (result.pitch_analysis
                ? ' · ' +
                  uiText('precision.lowConfidence') +
                  ' ' +
                  result.pitch_analysis.quality.lowConfidenceNotes +
                  (result.pitch_analysis.quality.lowConfidenceExamples || [])
                      .map((n) => ' [' + n.start.toFixed(2) + '–' + n.end.toFixed(2) + 's]')
                      .join('')
                : '') +
            (result.metadata?.alternative_error ? ' · ' + uiText('precision.compareFailed') : '');
    } catch (e) {
        $('melodyStatus').textContent = e.message;
    } finally {
        analysisJob = null;
        $('separateVocals').disabled = $('extractMelody').disabled = false;
        $('cancelMelody').hidden = true;
    }
}
function applyGeneratedMelody(result) {
    const merged = mergeGeneratedMelody(
        editingNotes(),
        melodyOriginal,
        result.notes,
        $('preserveManualMelody').checked,
        result.analysis_range,
    );
    referenceRevision++;
    setNotes(merged.notes);
    melodyOriginal = result.analysis_range
        ? mergeGeneratedMelody(
              melodyOriginal,
              melodyOriginal,
              result.notes,
              false,
              result.analysis_range,
          ).notes
        : structuredClone(result.notes);
    const curves =
        pitchAnalysis?.curves ||
        (pitchAnalysis?.url
            ? [{ url: pitchAnalysis.url, range: pitchAnalysis.range || null }]
            : []);
    pitchAnalysis = result.pitch_analysis
        ? {
              ...structuredClone(result.pitch_analysis),
              range: result.analysis_range || null,
              curves: [
                  ...new Map(
                      [
                          ...curves,
                          { url: result.pitch_analysis.url, range: result.analysis_range || null },
                      ].map((c) => [c.url, c]),
                  ).values(),
              ],
          }
        : null;
    generatedScore = { url: result.midi_url, name: 'generated-melody.mid' };
    $('generatedMidi').href = result.midi_url;
    $('generatedMidi').hidden = false;
    $('melodyCurve').hidden = !pitchAnalysis?.url;
    if (pitchAnalysis?.url) $('melodyCurve').href = pitchAnalysis.url;
    $('melodyProtected').textContent = uiText('precision.protected', { 0: merged.protectedCount });
}
$('separateVocals').onclick = () => vocalAnalysis('separate');
$('extractMelody').onclick = () => vocalAnalysis('melody');
function updateMelodyInput() {
    $('melodyCompareOriginal').disabled = $('melodyInputMode').value !== 'separate';
    $('leadFocus').disabled = $('melodyInputMode').value === 'original';
}
$('melodyInputMode').onchange = updateMelodyInput;
$('cancelMelody').onclick = () =>
    analysisJob && api('/api/alignment/' + analysisJob + '/cancel', { method: 'POST' });
$('gpuStatus').onclick = async () => {
    try {
        const d = await runJob({ operation: 'status' });
        $('gpuStatusText').textContent =
            'GPU: ' +
            (d.gpu_available ? d.gpu_name : uiText('editor.93fdcb154739')) +
            uiText('editor.f04c8e1fc956') +
            (d.demucs ? uiText('editor.71f37ee5d9c9') : uiText('editor.6303b6d92650')) +
            ' / MIDI: ' +
            (d.melody || d.pesto ? uiText('editor.71f37ee5d9c9') : uiText('editor.6303b6d92650'));
    } catch (e) {
        $('gpuStatusText').textContent = e.message;
    }
};
$('syntheticPreset').onclick = () => {
    $('alignSynthetic').checked = true;
    $('alignThreshold').value = 0.15;
    $('alignModel').value = 'small';
    toast(uiText('editor.cb1774c501f7'));
};
new MutationObserver(() => {
    if (!$('addDialog').open) {
        editorSerial++;
        $('vocalPreview').pause();
    }
}).observe($('addDialog'), { attributes: true, attributeFilter: ['open'] });

$('fetchMediaInfo').onclick = async () => {
    const b = $('fetchMediaInfo');
    b.disabled = true;
    try {
        const source = await getSource();
        if (source.type === 'file') {
            const audio = new Audio(source.url);
            const length = await new Promise((resolve, reject) => {
                const timer = setTimeout(() => {
                    audio.removeAttribute('src');
                    reject(Error(uiText('editor.89591ed99b8f')));
                }, 10000);
                audio.onloadedmetadata = () => {
                    clearTimeout(timer);
                    resolve(audio.duration);
                };
                audio.onerror = () => {
                    clearTimeout(timer);
                    reject(Error(uiText('editor.bf3e18c755ff')));
                };
            });
            if (Number.isFinite(length)) $('songDuration').value = length;
            audio.removeAttribute('src');
        } else throw Error(uiText('editor.e18dab8bc30a'));
        $('mediaInfoStatus').textContent =
            uiText('editor.3090e15c93f2') + durationLabel(Number($('songDuration').value));
    } catch (e) {
        $('mediaInfoStatus').textContent = e.message;
    } finally {
        b.disabled = false;
    }
};

$('durationManual').onchange = () => {
    $('songDuration').disabled = !$('durationManual').checked;
};
async function sourceDuration(source) {
    if (source.type !== 'file') throw Error(uiText('editor.e18dab8bc30a'));
    const audio = new Audio();
    return new Promise((resolve, reject) => {
        const dispose = () => {
            clearTimeout(timeout);
            audio.onloadedmetadata = audio.onerror = null;
            audio.removeAttribute('src');
            audio.load();
        };
        const timeout = setTimeout(() => {
            dispose();
            reject(Error(uiText('editor.3b6c31eb5406')));
        }, 8000);
        audio.onloadedmetadata = () => {
            const seconds = audio.duration;
            dispose();
            Number.isFinite(seconds) && seconds > 0
                ? resolve(seconds)
                : reject(Error(uiText('editor.3b6c31eb5406')));
        };
        audio.onerror = () => {
            dispose();
            reject(Error(uiText('editor.bf3e18c755ff')));
        };
        audio.src = source.url;
        audio.load();
    });
}

$('okmExport').onclick = () => {
    try {
        const song = {
            cues: structuredClone(cues),
            duration: num('songDuration'),
            dataLicense: {
                name: $('dataLicenseName').value,
                author: $('dataLicenseAuthor').value,
                url: $('dataLicenseUrl').value,
            },
        };
        const data = splitKaraoke(song).karaoke,
            url = URL.createObjectURL(
                new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
            ),
            a = document.createElement('a');
        a.href = url;
        a.download = 'karaoke.okm';
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
        toast(e.message);
    }
};
$('okmFile').onchange = async () => {
    try {
        const file = $('okmFile').files[0];
        if (!file) return;
        if (file.size > 8e6) throw Error(uiText('editor.227280774b91'));
        const data = validateOkm(JSON.parse(await file.text()));
        const document = splitKaraoke({ cues }).lyrics,
            joined = joinKaraoke(document, data);
        cues = joined.cues;
        plainUnstamped = false;
        alignmentChanged();
        $('songDuration').value = data.duration;
        for (const [id, key] of [
            ['dataLicenseName', 'name'],
            ['dataLicenseAuthor', 'author'],
            ['dataLicenseUrl', 'url'],
        ])
            $(id).value = data.license?.[key] || '';
        renderCues();
        toast(uiText('editor.806fc88804ad'));
    } catch (e) {
        toast(e.message);
    }
};

$('track').onchange = () => {
    if (tracks.length && acceptedScoreFile && tracks.length > 1) {
        const trackIndex = Number($('track').value);
        sourceTrack = { trackIndex, trackName: tracks[trackIndex].name };
        referenceRevision++;
        melodyOriginal = structuredClone(editingNotes());
    }
};

async function loadReference(song) {
    if (
        song?.melodyOriginal?.length ||
        !/^\/media\/.*\.(mid|midi|ust|ustx)$/i.test(song?.scoreSource?.url || '')
    )
        return;
    const token = editorSerial,
        revision = referenceRevision;
    try {
        const response = await fetch(song.scoreSource.url);
        if (!response.ok) throw Error(uiText('editor.131eb471aaef'));
        if (Number(response.headers.get('Content-Length')) > 20 * 1024 ** 2)
            throw Error(uiText('editor.0d4aa540d0f3'));
        const buffer = await response.arrayBuffer();
        if (buffer.byteLength > 20 * 1024 ** 2) throw Error(uiText('editor.0d4aa540d0f3'));
        const ts = await melodyTracks(buffer, song.scoreSource.url, (text) =>
            api('/api/import/ustx', {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain' },
                body: text,
            }),
        );
        if (token !== editorSerial || revision !== referenceRevision) return;
        const index = song.scoreSource.trackIndex,
            indexed = Number.isInteger(index) ? ts[index] : null,
            names = ts.filter((t) => t.name === song.scoreSource.trackName),
            named =
                indexed?.name === song.scoreSource.trackName
                    ? indexed
                    : names.length === 1
                      ? names[0]
                      : null,
            match = ts.filter((t) => t.notes.length === song.notes?.length);
        if (ts.length > 1 && !named && match.length !== 1) {
            toast(uiText('editor.c740308a80d8'));
            return;
        }
        const track = named || match[0] || ts[0];
        if (track?.notes?.length)
            melodyOriginal = track.notes.map((n) => ({
                ...n,
                start: n.start + (song.scoreOffset || 0),
                end: n.end + (song.scoreOffset || 0),
            }));
    } catch (e) {
        if (token === editorSerial && revision === referenceRevision)
            toast(e.message + uiText('editor.ced2314dc9ff'));
    }
}

registerDialogState($('addDialog'), () => ({
    cues,
    notes: editingNotes(),
    generatedVocal,
    generatedInstrumental,
    generatedScore,
}));
