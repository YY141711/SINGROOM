// SPDX-License-Identifier: GPL-3.0-only
import { t as uiText } from './i18n.js';
import { markManualNotes } from './melody-reference.js';
import { avoidCaptionOverlaps } from './timeline-lanes.js';
import { splitCueKeepingText } from './timeline-edit-model.js';
import {
    isRowReset,
    rowReset,
    snapTime,
    snapMove,
    joinSelectedNotes,
    connectedCueBoundary,
} from './timeline-operations.js';
import { sendTimelinePreview, stopTimelinePreview } from './timeline-stage-preview.js';
import { registerDialogState, dialogChanged, touchDialog } from './dialog-dirty.js';
import { splitNote, restoreMelodyRange, timelineZone } from './timeline-tools-model.js';
import { resetAlignmentUI, alignmentChanged, confidence } from './alignment-ui.js';
import { stampRow } from './tap-sync-model.js';
import { shiftTiming } from './alignment-model.js';
import {
    typedPitch,
    noteFieldPresentation,
    zoomScroll,
    visualClock,
    resolveTimelineSource,
    timelineKeyAction,
} from './timeline-preview-model.js';
import { selectOutput, userMessage } from './user-errors.js';
import { melodyTracks, placeMelody, melodyOffset } from './melody-import.js';
import { cleanMidiOverlaps, midiBytes, midiTime } from './midi-model.js';
import { confirmMenu } from './menu-ui.js';
import { CAPTION_PARTS, captionPart, captionLanes } from './caption-parts.js';
import {
    TimelineHistory,
    retimeCue,
    splitCue,
    pasteItems,
    intersects,
    moveTimelineItems,
} from './timeline-edit-model.js';
import { retimeNotes, scaleNoteRange } from './timeline-model.js';
import { $, toast, db, api } from './shared.js';
import { esc, rubyHTML } from './model.js';
import { readingEditorHTML, editCaptionReading } from './caption-reading-editor.js';
import { captionReading, captionWithRuby } from './caption-edit.js';
import { chooseCaptionSplit } from './timeline-split-ui.js';
import { renderRolling } from './rolling-lyrics.js';
import { GuideAudio } from './guide-audio.js';
let playbackMode = 'analysis',
    waveMode = 'analysis';
let waveDuration = 0,
    waveTicket = 0,
    playTicket = 0,
    visualReference = null,
    previewSources = new Map(),
    scrubbing = false,
    zoomScale = 45;
let restoreMode = false,
    restoreDrag = null,
    restoreRange = null;
let referenceNotes = [],
    alignmentMetadata = null,
    tapIndex = 0,
    tapPart = 'start';
let context,
    notes = [],
    cues = [],
    selected = null,
    drag = null,
    ctx,
    guide,
    wave = [],
    serial = 0,
    timer,
    standalone = false,
    standaloneAt = 0,
    standaloneStarted = 0,
    hasSource = false;
let transportObserver = null;
export function bindTimelineTransport(observer) {
    transportObserver = observer;
    return { toggle: togglePreview, seek };
}
function refreshTransport() {
    transportObserver?.({ time: previewTime(), duration: contentDuration(), playing: playing() });
}
export function configureTimeline(value) {
    context = value;
}
const scale = () => Number($('timelineZoom').value),
    contentDuration = () =>
        Math.max(
            context?.duration?.() || 0,
            $('timelineAudio').duration || 0,
            ...notes.map((n) => n.end),
            ...cues.map((c) => c.end || 0),
            waveDuration,
            10,
        ),
    duration = () => Math.max(contentDuration(), pendingMelodyEnd());
// 計算結果は同期描画の間だけ共有し、ドラッグやUndo後に古い配置を残さない。
let drawingLayout;
function measurePitch() {
    let low = 60,
        high = 60;
    for (const list of [notes, pendingNotes]) {
        for (const note of list) {
            low = Math.min(low, note.midi);
            high = Math.max(high, note.midi);
        }
    }
    return { bottom: low - 3, step: Math.min(8, 110 / (high - low + 6)) };
}
const cueLane = (i) => (drawingLayout?.lanes ?? captionLanes(cues))[i] || 0,
    cueRows = () => drawingLayout?.rows ?? Math.max(1, ...captionLanes(cues).map((x) => x + 1)),
    extraHeight = () => (cueRows() - 1) * 70,
    cueY = (i) => (isRowReset(cues[i]) ? 78 : 100 + cueLane(i) * 70);
const pitchBottom = () => (drawingLayout ?? measurePitch()).bottom,
    pitchStep = () => (drawingLayout ?? measurePitch()).step,
    pitchY = (m) => 280 + extraHeight() - (m - pitchBottom()) * pitchStep();
const objectWidth = (kind, n) =>
    kind === 'cue' && isRowReset(n) ? 96 : Math.max(3, (n.end - n.start) * scale());
function timelineGrid(width) {
    let html = '<g pointer-events="none" aria-hidden="true">';
    for (let row = 0; row < cueRows(); row++)
        html += `<rect x="0" y="${80 + row * 70}" width="${width}" height="70" fill="${row % 2 ? '#202532' : '#171c25'}"/>`;
    for (let m = Math.max(0, Math.floor(pitchBottom())); m <= 127; m++) {
        const y = pitchY(m);
        if (y < 170 + extraHeight()) break;
        const black = [1, 3, 6, 8, 10].includes(m % 12);
        html +=
            '<rect x="0" y="' +
            y +
            '" width="' +
            width +
            '" height="' +
            pitchStep() +
            '" fill="' +
            (black ? '#101218' : '#191c25') +
            '"/><line x1="0" x2="' +
            width +
            '" y1="' +
            y +
            '" y2="' +
            y +
            '" stroke="#30333e"/>';
        if (m % 12 === 0)
            html +=
                '<text x="4" y="' +
                (y + 8) +
                '" fill="#9399ab" font-size="10">C' +
                (Math.floor(m / 12) - 1) +
                '</text>';
    }
    return html + '</g>';
}
function draw() {
    const prior = drawingLayout;
    const lanes = captionLanes(cues);
    drawingLayout = { lanes, rows: Math.max(1, ...lanes.map((x) => x + 1)), ...measurePitch() };
    try {
        drawTimeline();
    } finally {
        drawingLayout = prior;
    }
}
function drawTimeline() {
    syncSelectionFields();
    syncImportPreview();
    if (!$('timelineSyncPanel').hidden) refreshAnalysis();
    if (!$('timelineRubyPreview').contains?.(document.activeElement))
        $('timelineRubyPreview').innerHTML =
            selected?.kind === 'cue' && cues[selected.index]
                ? readingEditorHTML(cues[selected.index], selected.index)
                : '';
    const px = scale(),
        width = Math.max(700, (duration() + 5) * px),
        svg = $('timelineSvg');
    svg.setAttribute('width', width);
    svg.setAttribute('height', 420 + extraHeight());
    svg.dataset.fullHeight = String(420 + extraHeight());
    svg.dataset.noteStart = String(170 + extraHeight());
    let html = timelineGrid(width);
    const tick = px >= 160 ? 0.5 : px >= 60 ? 1 : 5;
    for (let t = 0, end = duration(); t < end; t += tick)
        html +=
            '<text class="timeline-time-label" x="' +
            t * px +
            '" y="16">' +
            t +
            's</text><line x1="' +
            t * px +
            '" x2="' +
            t * px +
            '" y1="20" y2="' +
            (400 + extraHeight()) +
            '" stroke="#39445b"/>';
    html +=
        '<polyline fill="none" stroke="#8494ac" points="' +
        wave
            .map(
                (v, i) =>
                    (i / Math.max(1, wave.length - 1)) * waveDuration * px + ',' + (65 - v * 35),
            )
            .join(' ') +
        '"/>';
    for (const [i, c] of cues.entries())
        if (Number.isFinite(c.start) && Number.isFinite(c.end))
            html +=
                '<g data-kind="cue" data-index="' +
                i +
                '"><rect x="' +
                c.start * px +
                '" y="' +
                cueY(i) +
                '" width="' +
                objectWidth('cue', c) +
                '" height="' +
                (isRowReset(c) ? 18 : 42) +
                '" fill="' +
                (isRowReset(c)
                    ? '#72c9a7'
                    : c.kind === 'interlude'
                      ? '#9399ab'
                      : c.chorus
                        ? '#ffe985'
                        : captionPart(c.part)?.color || '#386d92') +
                '"/>' +
                '<foreignObject x="' +
                (c.start * px + 3) +
                '" y="' +
                (cueY(i) + 1) +
                '" width="' +
                Math.max(20, objectWidth('cue', c) - 6) +
                '" height="' +
                (isRowReset(c) ? 18 : 40) +
                '" pointer-events="none"><div xmlns="http://www.w3.org/1999/xhtml" class="timeline-object-caption ' +
                (isRowReset(c) ? 'timeline-reset-caption' : '') +
                '" style="color:' +
                (c.chorus || c.kind === 'interlude' ? '#101218' : '#ffffff') +
                '">' +
                (isRowReset(c)
                    ? uiText('timeline.62845c654931')
                    : c.kind === 'interlude'
                      ? uiText('timeline.6ddc515ce3d9')
                      : esc(captionPart(c.part)?.symbol || '') + rubyHTML(captionWithRuby(c))) +
                '</div></foreignObject></g>';
    html += importGhostHTML(px);
    for (const [i, n] of notes.entries())
        html +=
            '<rect data-kind="note" data-index="' +
            i +
            '" x="' +
            n.start * px +
            '" y="' +
            pitchY(n.midi) +
            '" width="' +
            Math.max(3, (n.end - n.start) * px) +
            '" height="12" fill="' +
            (n.kind === 'interlude'
                ? '#9399ab'
                : n.chorus
                  ? '#ffe985'
                  : captionPart(n.part)?.color || '#ef79af') +
            '" opacity="' +
            (Number.isFinite(n.confidence) &&
            n.confidence < (db.settings.scoringPolicy?.referenceConfidence ?? 0.5) &&
            !n.manualEdited
                ? 0.5
                : 1) +
            '"><title>' +
            n.start.toFixed(2) +
            '–' +
            n.end.toFixed(2) +
            's' +
            (Number.isFinite(n.confidence)
                ? ' · ' + uiText('precision.confidence') + ' ' + n.confidence.toFixed(2)
                : '') +
            '</title></rect>' +
            ('<text x="' +
                n.start * px +
                '" y="' +
                (pitchY(n.midi) - 4) +
                '">' +
                esc(n.lyric || '') +
                '</text>');
    if (notes.length) {
        const picked = multi.filter((x) => x.kind === 'note').map((x) => notes[x.index]),
            range = picked.length ? picked : notes;
        const a = Math.min(...range.map((n) => n.start)) * px,
            b = Math.max(...range.map((n) => n.end)) * px;
        html +=
            '<rect data-band-move="note" x="' +
            a +
            '" y="' +
            (340 + extraHeight()) +
            '" width="' +
            (b - a) +
            '" height="18" fill="#72c9a7" opacity=".4"/><text x="' +
            (a + 15) +
            '" y="' +
            (353 + extraHeight()) +
            uiText('timeline.dfd600635efc') +
            (multi.some((x) => x.kind === 'note')
                ? uiText('timeline.918977b4efb4')
                : uiText('timeline.98b045e9aab9')) +
            '</text>' +
            ['left', 'right']
                .map(
                    (edge, i) =>
                        '<rect data-scale="' +
                        edge +
                        '" x="' +
                        ((i ? b : a) - 6) +
                        '" y="' +
                        (337 + extraHeight()) +
                        '" width="12" height="18" fill="#72c9a7"/>',
                )
                .join('');
    }
    svg.innerHTML =
        html +
        selectionOverlay() +
        '<line id="timelineCursor" x1="' +
        previewTime() * px +
        '" x2="' +
        previewTime() * px +
        '" y1="0" y2="' +
        (400 + extraHeight()) +
        '" stroke="#ffe985" pointer-events="none"/>';
}
function choose(kind, index) {
    const marker = kind === 'cue' && isRowReset(cues[index]);
    $('timelineEnd').disabled = marker;
    const p = marker
        ? { label: uiText('timeline.7591289ef718'), value: '', showMain: false, showPitch: false }
        : noteFieldPresentation(kind, (kind === 'cue' ? cues : notes)[index]);
    $('timelineLyricHeading').textContent = p.label;
    $('timelineLyricLabel').hidden = !p.showMain;
    $('timelinePitchLabel').hidden = !p.showPitch;
    $('timelineNoteLyric').type = p.asPitch ? 'number' : 'text';
    $('timelineNoteLyric').dataset.mode = p.asPitch ? 'pitch' : 'lyric';
    if (p.asPitch) {
        $('timelineNoteLyric').min = 0;
        $('timelineNoteLyric').max = 127;
        $('timelineNoteLyric').step = 1;
    } else {
        for (const key of ['min', 'max', 'step']) $('timelineNoteLyric').removeAttribute?.(key);
    }
    $('timelineRubyPreview').innerHTML =
        kind === 'cue' && !marker ? readingEditorHTML(cues[index], index) : '';
    $('timelinePart').disabled = false;
    $('timelinePart').value = itemPart((kind === 'cue' ? cues : notes)[index]);
    selected = { kind, index };
    if (!multi.some((x) => x.kind === kind && x.index === index)) multi = [selected];
    const n = (kind === 'note' ? notes : cues)[index];
    $('timelineNoteLyric').disabled = false;
    $('timelineNoteLyric').value = p.value;
    $('timelineStart').value = n.start;
    $('timelineEnd').value = n.end;
    $('timelinePitch').value = kind === 'note' ? n.midi : '';
    $('timelinePitch').disabled = kind !== 'note';
}
function moveCue(c, start, end) {
    Object.assign(c, retimeCue(c, start, end));
}
$('timelineSvg').onpointerdown = (e) => {
    const edge = e.target.dataset.scale;
    if (edge) {
        drag = {
            edge,
            x: e.clientX,
            original: structuredClone(notes),
            start: Math.min(...notes.map((n) => n.start)),
            end: Math.max(...notes.map((n) => n.end)),
        };
        selected = null;
        $('timelineSvg').setPointerCapture(e.pointerId);
        return;
    }
    const target = e.target.closest('[data-kind]');
    if (!target) return;
    const kind = target.dataset.kind,
        index = Number(target.dataset.index);
    choose(kind, index);
    const n = (kind === 'note' ? notes : cues)[index],
        rect = $('timelineSvg').getBoundingClientRect(),
        x = e.clientX - rect.left;
    drag = {
        kind,
        index,
        x: e.clientX,
        y: e.clientY,
        start: n.start,
        end: n.end,
        midi: n.midi,
        step: pitchStep(),
        resize: false,
    };
    $('timelineSvg').setPointerCapture(e.pointerId);
};
$('timelineSvg').onpointermove = (e) => {
    if (!drag) return;
    if (!e.buttons) {
        drag = null;
        return;
    }
    if (drag.edge) {
        const delta = (e.clientX - drag.x) / scale(),
            start =
                drag.edge === 'left'
                    ? Math.max(0, Math.min(drag.end - 0.000001, drag.start + delta))
                    : drag.start,
            end =
                drag.edge === 'right'
                    ? Math.max(drag.start + 0.000001, drag.end + delta)
                    : drag.end;
        notes = scaleNoteRange(drag.original, start, end);
        $('timelineBpmFrom').value = notes.find((n) => n.tempo)?.tempo || 120;
        $('timelineBpmTo').value = $('timelineBpmFrom').value;
        draw();
        return;
    }
    if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) < 2) return;
    const n = (drag.kind === 'note' ? notes : cues)[drag.index],
        delta = (e.clientX - drag.x) / scale(),
        start = drag.resize ? drag.start : Math.max(0, drag.start + delta),
        end = drag.resize
            ? Math.max(start + (drag.kind === 'note' ? 0.000001 : 0.04), drag.end + delta)
            : start + drag.end - drag.start;
    if (drag.kind === 'cue') moveCue(n, start, end);
    else {
        Object.assign(n, {
            start,
            end,
            midi: Math.max(
                0,
                Math.min(127, drag.midi - Math.round((e.clientY - drag.y) / drag.step)),
            ),
        });
    }
    choose(drag.kind, drag.index);
    draw();
};
$('timelineSvg').onpointerup = () => {
    drag = null;
};
$('timelineZoom').oninput = () => {
    const viewport = $('timelineViewport'),
        next = scale(),
        scroll = zoomScroll(
            previewTime(),
            zoomScale,
            next,
            viewport.scrollLeft || 0,
            viewport.clientWidth || 700,
        );
    draw();
    viewport.scrollLeft = scroll;
    zoomScale = next;
};
$('timelineUpdate').onclick = () => {
    if (!selected) return;
    const start = Number($('timelineStart').value),
        end = Number($('timelineEnd').value);
    if (selected.kind === 'cue' && isRowReset(cues[selected.index])) {
        $('timelineEnd').value = start + 0.001;
    }
    if (
        !Number.isFinite(start + end) ||
        start < 0 ||
        (!isRowReset(cues[selected.index]) && end <= start)
    )
        return toast(uiText('timeline.992877de434c'));
    const n = (selected.kind === 'note' ? notes : cues)[selected.index];
    if (selected.kind === 'cue') {
        moveCue(n, start, isRowReset(n) ? start + 0.001 : end);
        if (!isRowReset(n) && n.text !== $('timelineNoteLyric').value) {
            n.text = $('timelineNoteLyric').value;
            delete n.words;
            delete n.ruby;
            delete n.rubySource;
        }
    } else {
        const asPitch = $('timelineNoteLyric').dataset.mode === 'pitch',
            pitch = typedPitch(asPitch ? $('timelineNoteLyric').value : $('timelinePitch').value);
        Object.assign(n, { start, end });
        if (pitch !== null) n.midi = pitch;
        if (!asPitch) n.lyric = $('timelineNoteLyric').value;
    }
    if (selected?.kind === 'cue')
        $('timelineRubyPreview').innerHTML = readingEditorHTML(
            cues[selected.index],
            selected.index,
        );
    draw();
};
$('timelineAddNote').onclick = () => {
    const start = previewTime();
    notes.push({ start, end: start + 0.5, midi: 60 });
    choose('note', notes.length - 1);
    draw();
};
$('timelineDeleteNote').onclick = () => {
    if (selected?.kind === 'note') {
        notes.splice(selected.index, 1);
        selected = null;
        draw();
    }
};
function close() {
    clearPendingImport(false);
    moveTapPreview(false);
    stopTimelinePreview();
    $('timelineMainPreview').checked = false;
    standalone = false;
    drag = null;
    gestureBefore = null;
    rightGesture = null;
    marquee = null;
    $('timelineContext').hidden = true;
    serial++;
    clearInterval(timer);
    $('timelineAudio').pause();
    guide?.stop();
    $('timelineMV').pause?.();
    $('timelineMV').removeAttribute?.('src');
    visualReference = null;
    for (const id of ['timelineSyncDialog', 'timelineTapDialog']) if ($(id).open) $(id).close();
    $('timelineDialog').close();
    if (context.alignmentConfig) resetAlignmentUI(context.alignmentConfig());
}
$('timelineClose').onclick = async () => {
    if (!dialogChanged($('timelineDialog')) || (await confirmMenu(uiText('timeline.28f03e415c91'))))
        close();
};
$('timelineDialog').oncancel = (e) => {
    if ((e.target && e.target !== $('timelineDialog')) || e.isTrusted) return;
    e.preventDefault();
    close();
};
$('timelineApply').onclick = () => {
    try {
        repairMidi();
    } catch (e) {
        return toast(e.message);
    }
    context.apply(notes, cues, referenceNotes, alignmentMetadata);
    close();
    toast(uiText('timeline.19d4cba7f193'));
};
async function ensureAudio() {
    if (!ctx || ctx.state === 'closed') {
        ctx = new AudioContext();
        guide = new GuideAudio(ctx);
    }
    await ctx.resume();
    const output = db.settings.output || '';
    await selectOutput(ctx, output, toast);
    await selectOutput($('timelineAudio'), output, toast);
    if (ctx.state !== 'running') throw Error(uiText('timeline.13ea941f9573'));
}
function previewTime() {
    return hasSource
        ? $('timelineAudio').currentTime
        : standaloneAt + (standalone ? (performance.now() - standaloneStarted) / 1000 : 0);
}
async function playPreview() {
    const token = serial;
    await ensureAudio();
    if (token !== serial || !$('timelineDialog').open) return;
    if (hasSource) {
        if ($('timelineAudio').ended) $('timelineAudio').currentTime = 0;
        await $('timelineAudio').play();
        if (token !== serial) {
            $('timelineAudio').pause();
            return;
        }
    } else {
        if (standaloneAt >= duration()) standaloneAt = 0;
        standaloneStarted = performance.now();
        standalone = true;
    }
    $('timelineStatus').textContent = hasSource
        ? uiText('timeline.33dcd1b56ff6')
        : uiText('timeline.5a9cfba34c95');
}
$('timelineAudio').onerror = () => {
    hasSource = false;
    standaloneAt = 0;
    $('timelineStatus').textContent = uiText('timeline.c3ceb69d9bdf');
};
$('timelineAudio').onplay = () => ensureAudio().catch((e) => toast(e.message));
$('timelineAudio').onpause = () => {
    guide?.stop();
    syncPreviewVisual(previewTime(), true);
};
$('timelineGuide').onchange = () => {
    if (!$('timelineGuide').checked) {
        guide?.stop();
        return;
    }
    if (!notes.length) {
        $('timelineGuide').checked = false;
        toast(uiText('timeline.3fa48d329056'));
    }
};
async function togglePreview() {
    if (hasSource && !$('timelineAudio').paused) {
        $('timelineAudio').pause();
        return;
    }
    if (!hasSource && standalone) {
        standaloneAt = previewTime();
        standalone = false;
        guide?.stop();
        return;
    }
    try {
        await playPreview();
    } catch (e) {
        if ($('timelineDialog').open) toast(e.message);
    }
}
$('timelineAddCue').onclick = () => {
    const start = previewTime();
    cues.push({
        text: uiText('timeline.d857a721e439'),
        start,
        end: start + 3,
        matched: true,
        timing_source: 'manual',
    });
    choose('cue', cues.length - 1);
    draw();
    $('timelineNoteLyric').focus();
};
$('timelineDeleteCue').onclick = () => {
    if (selected?.kind === 'cue') {
        cues.splice(selected.index, 1);
        selected = null;
        draw();
    }
};
export async function openTimeline() {
    moveTapPreview(false);
    stopTimelinePreview();
    $('timelineMainPreview').checked = false;
    $('timelineRubyPreview').textContent = '';
    $('timelineTempoPanel').hidden = true;
    numberBefore = null;
    typingBefore = null;
    typingTarget = null;
    const token = ++serial;
    restoreMode = false;
    restoreRange = null;
    restoreDrag = null;
    $('timelineRestoreSelection').hidden = true;
    standalone = false;
    standaloneAt = 0;
    hasSource = false;
    scrubbing = false;
    waveDuration = 0;
    previewSources = new Map();
    zoomScale = scale();
    visualReference = null;
    $('timelineWaveSource').value = $('timelinePlaybackSource').value = 'analysis';
    playbackMode = waveMode = 'analysis';
    $('timelineMV').pause?.();
    $('timelineMV').hidden = true;
    $('timelineMVEmpty').hidden = false;
    ensureAudio().catch((e) => toast(e.message));
    history.reset();
    multi = [];
    drag = null;
    gestureBefore = null;
    rightGesture = null;
    marquee = null;
    for (const id of ['timelineStart', 'timelineEnd', 'timelineNoteLyric', 'timelinePitch'])
        $(id).value = '';
    $('timelineLyrics').style.left = '50%';
    $('timelineLyrics').style.bottom = '3%';
    notes = structuredClone(context.notes());
    referenceNotes = structuredClone(context.reference?.()?.length ? context.reference() : notes);
    alignmentMetadata = structuredClone(context.metadata?.() || null);
    tapIndex = 0;
    tapPart = 'start';
    $('timelineOffset').value = 0;
    $('timelineRestoreStart').value = 0;
    $('timelineSyncPanel').hidden = true;
    $('timelineTapPanel').hidden = true;
    $('timelineBpmFrom').value = notes.find((n) => n.tempo)?.tempo || 120;
    $('timelineBpmTo').value = $('timelineBpmFrom').value;
    $('timelineNoteOffset').value = 0;
    cues = structuredClone(context.cues()).map(captionWithRuby);
    resetTimelineAlignment();
    $('timelineRestoreEnd').value = duration();
    selected = null;
    wave = [];
    $('timelineRepairs').hidden = true;
    $('timelineMidiTrack').hidden = true;
    $('timelineImportTrack').hidden = true;
    clearPendingImport(false);
    $('timelineImportFollow').checked = true;
    $('timelineImportFollow').disabled = true;
    $('timelineImportOptions').hidden = true;
    $('timelineImportMode').value = 'replace';
    $('timelineImportAt').disabled = true;
    $('timelineDialog').showModal();
    try {
        repairMidi();
    } catch (e) {
        toast(e.message);
    }
    $('timelineDialog').scrollTop = 0;
    $('timelineViewport').scrollLeft = 0;
    $('timelineViewport').scrollTop = 0;
    $('timelineStatus').textContent = uiText('timeline.f15fc0260210');
    $('timelineAudio').pause();
    $('timelineAudio').removeAttribute('src');
    $('timelineAudio').load?.();
    $('timelineAudio').currentTime = 0;
    $('timelineContext').hidden = true;
    draw();
    updateHistory();
    clearInterval(timer);
    timer = setInterval(() => {
        const t = previewTime();
        refreshTransport();
        syncImportPreview(t);
        syncPreviewVisual(t);
        followCursor(t);
        const cursor = $('timelineCursor');
        cursor?.setAttribute('x1', t * scale());
        cursor?.setAttribute('x2', t * scale());
        renderRolling(
            $('timelineLyrics'),
            cues
                .filter((c) => Number.isFinite(c.start) && Number.isFinite(c.end))
                .sort((a, b) => a.start - b.start),
            t,
            true,
        );
        guide?.update(
            notes,
            t,
            0,
            $('timelineGuide').checked && (hasSource ? !$('timelineAudio').paused : standalone),
            Number($('timelineGuideVolume').value),
        );
        if ($('timelineMainPreview').checked)
            sendTimelinePreview({
                cues,
                time: t,
                visual: visualReference,
                playing: playing(),
                rate: $('timelineAudio').playbackRate || 1,
            });
        if (!hasSource && standalone && t >= contentDuration()) {
            standalone = false;
            standaloneAt = 0;
            guide?.stop();
        }
    }, 25);
    await Promise.allSettled([
        loadPreviewPlayback(0, false),
        loadPreviewWave(),
        loadPreviewVisual(),
    ]);
}
function sourceFor(mode) {
    if (!previewSources.has(mode)) {
        const p = resolveTimelineSource(context, mode).catch((e) => {
            if (previewSources.get(mode) === p) previewSources.delete(mode);
            throw e;
        });
        previewSources.set(mode, p);
    }
    return previewSources.get(mode);
}
async function loadPreviewPlayback() {
    const token = serial,
        ticket = ++playTicket,
        mode = $('timelinePlaybackSource').value || 'analysis';
    try {
        const source = await sourceFor(mode);
        if (token !== serial || ticket !== playTicket) return;
        const at = previewTime(),
            resume = playing();
        playbackMode = mode;
        $('timelineAudio').pause();
        standalone = false;
        hasSource = true;
        $('timelineAudio').src = source.url;
        $('timelineAudio').onloadedmetadata = () => {
            if (token === serial && ticket === playTicket) {
                $('timelineAudio').currentTime = Math.min(at, $('timelineAudio').duration || at);
                draw();
                syncPreviewVisual(previewTime(), true);
            }
        };
        $('timelineAudio').load?.();
        if ($('timelineAudio').readyState >= 1) $('timelineAudio').onloadedmetadata();
        if (resume) await playPreview();
        if (token !== serial || ticket !== playTicket) return;
        $('timelineStatus').textContent = uiText('timeline.51ef4435d5b2');
    } catch (e) {
        if (token === serial && ticket === playTicket) {
            $('timelinePlaybackSource').value = playbackMode;
            $('timelineStatus').textContent = userMessage(e) + uiText('timeline.3fbf917aeea7');
        }
    }
}
async function loadPreviewWave() {
    const token = serial,
        ticket = ++waveTicket,
        mode = $('timelineWaveSource').value || 'analysis';
    try {
        const source = await sourceFor(mode);
        if (token !== serial || ticket !== waveTicket) return;
        await ensureAudio();
        if (token !== serial || ticket !== waveTicket) return;
        const response = await fetch(source.url);
        if (!response.ok) throw Error(uiText('timeline.f1ce30a889ae'));
        if (Number(response.headers.get('Content-Length')) > 100 * 1024 ** 2)
            throw Error(uiText('timeline.557529123090'));
        const bytes = await response.arrayBuffer();
        if (bytes.byteLength > 100 * 1024 ** 2) throw Error(uiText('timeline.898d90013df9'));
        if (token !== serial || ticket !== waveTicket) return;
        const buffer = await ctx.decodeAudioData(bytes);
        if (token !== serial || ticket !== waveTicket) return;
        waveMode = mode;
        wave = [];
        waveDuration = buffer.duration;
        const data = buffer.getChannelData(0),
            step = Math.max(1, Math.floor(data.length / 2500));
        for (let i = 0; i < data.length; i += step) {
            let max = 0;
            for (let j = i; j < Math.min(data.length, i + step); j++)
                max = Math.max(max, Math.abs(data[j]));
            wave.push(max);
        }
        draw();
    } catch (e) {
        if (token === serial && ticket === waveTicket) {
            $('timelineWaveSource').value = waveMode;
            $('timelineStatus').textContent = userMessage(e) + uiText('timeline.badbb87a3ffa');
        }
    }
}
async function loadPreviewVisual() {
    const token = serial;
    try {
        const reference = await context.visual?.(() => sourceFor('accompaniment'));
        if (token !== serial) return;
        visualReference = reference || null;
        const video = $('timelineMV');
        video.hidden = !reference;
        $('timelineMVEmpty').hidden = Boolean(reference);
        if (!reference) return;
        if (!/^\/(media|backgrounds)\//.test(reference.url))
            throw Error(uiText('timeline.bc0c185429a6'));
        video.muted = true;
        video.loop = Boolean(reference.loop);
        video.src = reference.url;
        video.onloadedmetadata = () => {
            if (token === serial) syncPreviewVisual(previewTime(), true);
        };
        video.onerror = () => {
            if (token !== serial || video.error?.code === 1) return;
            video.hidden = true;
            $('timelineMVEmpty').hidden = false;
            $('timelineMVEmpty').textContent = uiText('timeline.eb2a95a903c8');
        };
        video.load?.();
        if (video.readyState >= 1) video.onloadedmetadata();
    } catch (e) {
        if (token === serial) {
            $('timelineMV').hidden = true;
            $('timelineMVEmpty').hidden = false;
            $('timelineMVEmpty').textContent = userMessage(e);
        }
    }
}
function syncPreviewVisual(t, force = false) {
    const video = $('timelineMV');
    if (!visualReference || !video.readyState || video.error) return;
    const point = visualClock(t, visualReference.offset, video.duration, visualReference.loop);
    if (force || Math.abs(video.currentTime - point.time) > (playing() ? 0.25 : 0.01))
        video.currentTime = point.time;
    const rate = $('timelineAudio').playbackRate || 1;
    if (video.playbackRate !== rate) video.playbackRate = rate;
    if (playing() && point.play) {
        if (video.paused) video.play()?.catch?.(() => {});
    } else video.pause();
}
$('timelineWaveSource').onchange = () => loadPreviewWave();
$('timelinePlaybackSource').onchange = () => loadPreviewPlayback();

$('timelineTempoOpen').onclick = () => {
    $('timelineTempoPanel').hidden = !$('timelineTempoPanel').hidden;
};
$('timelineTempoApply').onclick = () => {
    try {
        const from = Number($('timelineBpmFrom').value),
            to = Number($('timelineBpmTo').value),
            offset = Number($('timelineNoteOffset').value);
        notes = retimeNotes(notes, from, to, 0, offset);
        $('timelineBpmFrom').value = to;
        $('timelineNoteOffset').value = 0;
        selected = null;
        draw();
        toast(uiText('timeline.1f48626fd641'));
    } catch (e) {
        toast(e.message);
    }
};
$('timelineSvg').onpointercancel = $('timelineSvg').onlostpointercapture = () => {
    drag = null;
};

const history = new TimelineHistory();
let multi = [],
    clipboard = [],
    gestureBefore = null,
    marquee = null,
    rightGesture = null,
    menuTime = 0;
const snapshot = () => ({
    notes: structuredClone(notes),
    cues: structuredClone(cues),
    alignment: structuredClone(alignmentMetadata),
});
function restore(s) {
    notes = s.notes;
    cues = s.cues;
    alignmentMetadata = s.alignment || null;
    selected = null;
    multi = [];
    for (const id of ['timelineStart', 'timelineEnd', 'timelineNoteLyric', 'timelinePitch'])
        $(id).value = '';
    draw();
    updateHistory();
}
function syncSelectionFields() {
    const many = multi.length > 1;
    if (many || !selected) {
        $('timelineNoteFields').hidden = true;
        $('timelineRubyPreview').hidden = true;
    } else {
        $('timelineNoteFields').hidden = false;
        $('timelineRubyPreview').hidden = false;
    }
}
// 表示順が開始時刻と異なる場合や同時発音でも、元配列の順番を変えない。
function adjacentIndex(kind, direction) {
    const items = kind === 'note' ? notes : cues;
    const current = selected?.kind === kind ? selected.index : -1;
    const at = items[current]?.start ?? previewTime();
    let target = -1;
    for (let i = 0; i < items.length; i++) {
        const delta = items[i].start - at;
        if (
            delta * direction < 0 ||
            (delta === 0 && current >= 0 && (i - current) * direction <= 0)
        )
            continue;
        if (target < 0 || (items[i].start - items[target].start || i - target) * direction < 0)
            target = i;
    }
    return target;
}
export function findTimelineLyrics(query) {
    const needle = query.trim().normalize('NFKC').toLowerCase();
    return cues.map((cue,index) => ({ index, start:cue.start, text:cue.text || '' }))
        .filter(item => item.text && item.text.normalize('NFKC').toLowerCase().includes(needle))
        .sort((a,b) => a.start - b.start);
}
export function jumpToTimelineItem(kind, direction, index) {
    const items = kind === 'note' ? notes : cues;
    const target = index ?? adjacentIndex(kind, direction);
    if (!items[target]) return;
    multi = [];
    choose(kind, target);
    seek(items[target].start);
    draw();
    updateHistory();
    const viewport = $('timelineViewport');
    viewport.scrollLeft = Math.max(0, items[target].start * scale() - viewport.clientWidth * 0.22);
    const svg = $(
        kind === 'note' && !$('timelineNoteViewport').hidden ? 'timelineNoteSvg' : 'timelineSvg',
    );
    svg.querySelector('[data-kind="' + kind + '"][data-index="' + target + '"]')?.scrollIntoView({
        block: 'nearest',
        inline: 'nearest',
    });
}
function updateHistory() {
    const dialog = $('timelineDialog');
    if (dialog.dispatchEvent) dialog.dispatchEvent(new Event('timelinechange'));
    syncSelectionFields();
    for (const button of dialog.querySelectorAll?.('[data-jump-kind]') || []) {
        const items = button.dataset.jumpKind === 'note' ? notes : cues;
        button.disabled =
            !items.length ||
            (selected?.kind === button.dataset.jumpKind &&
                adjacentIndex(button.dataset.jumpKind, Number(button.dataset.jumpDirection)) < 0);
    }
    $('timelineUndo').disabled = !history.undoStack.length;
    $('timelineRedo').disabled = !history.redoStack.length;
    const assigned = new Set(multi.map(x => itemPart((x.kind === 'cue' ? cues : notes)[x.index] || {})));
    for (const b of dialog.querySelectorAll?.('[data-part-choice]') || []) {
        b.disabled = !multi.length;
        b.setAttribute('aria-pressed', String(assigned.size === 1 && assigned.has(b.dataset.partChoice)));
    }
    $('timelineSelection').textContent = multi.length
        ? multi.length + uiText('timeline.6fa55bdc4aa9')
        : '';
}
function commit(before) {
    markManualNotes(before.notes, notes);
    const changed = history.record(before, snapshot());
    if (changed) {
        touchDialog($('timelineDialog'));
        alignmentChanged();
    }
    updateHistory();
    return changed;
}
function edit(fn) {
    const before = snapshot();
    try {
        fn();
        if (selected && (selected.kind === 'cue' ? cues : notes)[selected.index])
            choose(selected.kind, selected.index);
        draw();
        commit(before);
    } catch (e) {
        restore(before);
        throw e;
    }
}
$('timelineRubyPreview').onfocusin = (e) => {
    const rt = e.target.closest?.('rt[data-reading-piece]');
    if (rt && rt.dataset.empty === 'true') rt.textContent = '';
};
$('timelineRubyPreview').onfocusout = (e) => {
    const rt = e.target.closest?.('rt[data-reading-piece]');
    if (!rt) return;
    const value = rt.textContent.replace(/\s/g, '');
    if (value === rt.dataset.readingValue) {
        rt.textContent = value || uiText('timeline.50c14419a7c0');
        return;
    }
    const index = Number(rt.dataset.readingCue);
    try {
        edit(() => {
            cues[index] = editCaptionReading(
                cues[index],
                rt.dataset.readingSource,
                Number(rt.dataset.readingIndex),
                Number(rt.dataset.readingPiece),
                value,
            );
        });
        rt.dataset.readingValue = value;
        rt.dataset.empty = String(!value);
        rt.textContent = value || uiText('timeline.50c14419a7c0');
    } catch (error) {
        rt.textContent = rt.dataset.readingValue || uiText('timeline.50c14419a7c0');
        toast(error.message);
        draw();
    }
};
$('timelineRubyPreview').onkeydown = (e) => {
    e.stopPropagation();
    const rt = e.target.closest?.('rt[data-reading-piece]');
    if (!rt) return;
    if (e.key === 'Enter') {
        e.preventDefault();
        rt.blur();
    }
    if (e.key === 'Escape') {
        e.preventDefault();
        rt.textContent = rt.dataset.readingValue;
        rt.blur();
    }
};
$('timelineUndo').onclick = () => {
    const s = history.undo(snapshot());
    if (s) {
        restore(s);
        alignmentChanged();
    }
};
$('timelineRedo').onclick = () => {
    const s = history.redo(snapshot());
    if (s) {
        restore(s);
        alignmentChanged();
    }
};
function itemRect(x) {
    const n = (x.kind === 'cue' ? cues : notes)[x.index];
    return n
        ? {
              x: n.start * scale(),
              y: x.kind === 'cue' ? cueY(x.index) : pitchY(n.midi),
              width: objectWidth(x.kind, n),
              height: x.kind === 'cue' ? (isRowReset(n) ? 18 : 42) : 12,
          }
        : null;
}
function selectionOverlay() {
    let html = multi
        .map((x) => {
            const r = itemRect(x);
            return r
                ? '<rect x="' +
                      r.x +
                      '" y="' +
                      r.y +
                      '" width="' +
                      r.width +
                      '" height="' +
                      r.height +
                      '" fill="none" stroke="#ffffff" stroke-width="2" pointer-events="none"/>'
                : '';
        })
        .join('');
    if (marquee)
        html +=
            '<rect x="' +
            marquee.x +
            '" y="' +
            marquee.y +
            '" width="' +
            marquee.width +
            '" height="' +
            marquee.height +
            '" fill="#386d92" fill-opacity=".3" stroke="#ffffff" pointer-events="none"/>';
    if (drag?.edge && gestureBefore?.notes.length) {
        const a = drag.start * scale(),
            b = drag.end * scale();
        html +=
            '<rect x="' +
            a +
            '" y="' +
            (320 + extraHeight()) +
            '" width="' +
            (b - a) +
            '" height="10" fill="#72c9a7" opacity=".3" pointer-events="none"/>';
    }
    const chosen = multi
            .filter((x) => x.kind === 'cue')
            .map((x) => cues[x.index])
            .filter((c) => !isRowReset(c) && Number.isFinite(c?.start) && Number.isFinite(c?.end)),
        list =
            multi.length && multi.every((x) => x.kind === 'cue' && isRowReset(cues[x.index]))
                ? []
                : chosen.length
                  ? chosen
                  : cues.filter(
                        (c) => !isRowReset(c) && Number.isFinite(c.start) && Number.isFinite(c.end),
                    );
    const bandY = chosen.length
        ? Math.max(...multi.filter((x) => x.kind === 'cue').map((x) => cueY(x.index))) + 47
        : 100 + (cueRows() - 1) * 70 + 47;
    if (drag?.cueEdge) {
        const a = drag.start * scale(),
            b = drag.end * scale();
        html +=
            '<rect x="' +
            a +
            '" y="' +
            (bandY - 10) +
            '" width="' +
            (b - a) +
            '" height="8" fill="#386d92" opacity=".3" pointer-events="none"/>';
    }
    if (list.length) {
        const a = Math.min(...list.map((c) => c.start)) * scale(),
            b = Math.max(...list.map((c) => c.end)) * scale();
        html +=
            '<rect data-band-move="cue" x="' +
            a +
            '" y="' +
            bandY +
            '" width="' +
            (b - a) +
            '" height="18" fill="#386d92" opacity=".6"/><text x="' +
            (a + 15) +
            '" y="' +
            (bandY + 13) +
            uiText('timeline.e7215015d3d1') +
            (chosen.length ? uiText('timeline.918977b4efb4') : uiText('timeline.98b045e9aab9')) +
            '</text>' +
            ['left', 'right']
                .map(
                    (edge, i) =>
                        '<rect data-cue-scale="' +
                        edge +
                        '" x="' +
                        ((i ? b : a) - 6) +
                        '" y="' +
                        (bandY - 3) +
                        '" width="12" height="24" fill="#386d92"/>',
                )
                .join('');
    }
    if (restoreRange)
        html +=
            '<rect class="melody-restore-selection" x="' +
            restoreRange.start * scale() +
            '" y="' +
            (170 + extraHeight()) +
            '" width="' +
            Math.max(1, (restoreRange.end - restoreRange.start) * scale()) +
            '" height="190" fill="#72c9a7" opacity=".3" pointer-events="none"/>';
    return html;
}
function playing() {
    return hasSource ? !$('timelineAudio').paused : standalone;
}
function seek(t) {
    t = Math.max(0, Math.min(duration(), t));
    if (hasSource)
        $('timelineAudio').currentTime = Math.min(
            t,
            Number.isFinite($('timelineAudio').duration) ? $('timelineAudio').duration : t,
        );
    else {
        standaloneAt = t;
        if (standalone) standaloneStarted = performance.now();
    }
    const cursor = $('timelineCursor');
    cursor?.setAttribute('x1', t * scale());
    cursor?.setAttribute('x2', t * scale());
    $('timelineCursorGrab')?.setAttribute('x', t * scale() - 6);
    syncPreviewVisual(t, true);
    syncImportPreview(previewTime());
    refreshTransport();
}
function followCursor(t) {
    if (!playing() || !$('timelineFollow').checked) return;
    const viewport = $('timelineViewport'),
        x = t * scale(),
        width = viewport.clientWidth || 700;
    if (x < viewport.scrollLeft || x >= viewport.scrollLeft + width - 8)
        viewport.scrollLeft = Math.max(0, x);
}
function point(e) {
    const r = $('timelineSvg').getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
}
function deleteSelection(kind) {
    const items = multi.length ? multi : selected ? [selected] : [];
    for (const k of ['cue', 'note']) {
        const indices = items
            .filter((x) => x.kind === k && (!kind || k === kind))
            .map((x) => x.index)
            .sort((a, b) => b - a);
        for (const i of indices) (k === 'cue' ? cues : notes).splice(i, 1);
    }
    selected = null;
    multi = [];
}
function copySelection() {
    const items = multi.length ? multi : selected ? [selected] : [];
    clipboard = items.map((x) => ({
        kind: x.kind,
        value: structuredClone((x.kind === 'cue' ? cues : notes)[x.index]),
    }));
    toast(clipboard.length + uiText('timeline.182a0d25c3c9'));
}
function markSelection() {
    for (const el of $('timelineSvg').querySelectorAll?.('[data-kind]') || []) {
        const on = multi.some(
            (x) => x.kind === el.dataset.kind && x.index === Number(el.dataset.index),
        );
        el.setAttribute('stroke', on ? '#ffffff' : 'none');
        el.setAttribute('stroke-width', '2');
    }
}
function pasteSelection(t) {
    edit(() => {
        multi = [];
        for (const x of pasteItems(clipboard, t)) {
            const list = x.kind === 'cue' ? cues : notes;
            list.push(x.value);
            multi.push({ kind: x.kind, index: list.length - 1 });
        }
        selected = multi.at(-1) || null;
    });
}
const originalDown = $('timelineSvg').onpointerdown,
    originalMove = $('timelineSvg').onpointermove;
$('timelineSvg').onpointerdown = (e) => {
    if (e.button === 0) e.preventDefault?.();
    $('timelineSvg').focus?.({ preventScroll: true });
    $('timelineContext').hidden = true;
    gestureBefore = snapshot();
    alignmentChanged();
    const p = point(e);
    if (restoreMode && e.button === 0) {
        restoreDrag = Math.max(0, p.x / scale());
        restoreRange = { start: restoreDrag, end: restoreDrag };
        $('timelineSvg').setPointerCapture(e.pointerId);
        draw();
        return;
    }
    if (e.button === 2) {
        e.preventDefault();
        rightGesture = {
            x: p.x,
            y: p.y,
            clientX: e.clientX,
            clientY: e.clientY,
            screenClientY: e.screenClientY ?? e.clientY,
            target: e.target,
            moved: false,
        };
        $('timelineSvg').setPointerCapture(e.pointerId);
        return;
    }

    const grip = bandGrip(p);
    if (grip) {
        const indices = grip.kind === 'cue' ? cueStretchIndices() : noteStretchIndices();
        if (!indices.length) return;
        const list = grip.kind === 'cue' ? cues : notes;
        drag = {
            ...(grip.kind === 'cue' ? { cueEdge: grip.edge } : { edge: grip.edge }),
            x: e.clientX,
            indices,
            original: structuredClone(list),
            start: Math.min(...indices.map((i) => list[i].start)),
            end: Math.max(...indices.map((i) => list[i].end)),
        };
        $('timelineSvg').setPointerCapture(e.pointerId);
        return;
    }
    const boundary =
        e.button === 0
            ? connectedCueBoundary(cues, captionLanes(cues), p.x, scale(), p.y, cueY)
            : null;
    if (boundary) {
        drag = { boundary };
        multi = [
            { kind: 'cue', index: boundary.previous },
            { kind: 'cue', index: boundary.next },
        ];
        selected = multi[0];
        $('timelineSvg').setPointerCapture(e.pointerId);
        draw();
        updateHistory();
        return;
    }
    const band = e.target.dataset.bandMove;
    if (band) {
        const list = band === 'cue' ? cues : notes;
        const picked = multi.filter(
            (x) => x.kind === band && !isRowReset((x.kind === 'cue' ? cues : notes)[x.index]),
        );
        const items = picked.length
            ? picked
            : list
                  .map((n, index) => ({ kind: band, index }))
                  .filter(
                      (x) =>
                          !isRowReset(list[x.index]) &&
                          Number.isFinite(list[x.index].start) &&
                          Number.isFinite(list[x.index].end),
                  );
        if (!items.length) return;
        multi = items;
        selected = items.at(-1);
        drag = { band, x: e.clientX, items };
        $('timelineSvg').setPointerCapture(e.pointerId);
        updateHistory();
        return;
    }
    const cueEdge = e.target.dataset.cueScale;
    if (cueEdge) {
        const indices = multi
                .filter((x) => x.kind === 'cue' && !isRowReset(cues[x.index]))
                .map((x) => x.index),
            valid = cues
                .map((c, i) => i)
                .filter(
                    (i) =>
                        !isRowReset(cues[i]) &&
                        Number.isFinite(cues[i].start) &&
                        Number.isFinite(cues[i].end),
                ),
            chosen = indices.length ? indices : valid;
        if (!chosen.length) return;
        drag = {
            cueEdge,
            x: e.clientX,
            indices: chosen,
            original: structuredClone(cues),
            start: Math.min(...chosen.map((i) => cues[i].start)),
            end: Math.max(...chosen.map((i) => cues[i].end)),
        };
        $('timelineSvg').setPointerCapture(e.pointerId);
        return;
    }
    const target = e.target.closest?.('[data-kind]');
    if (e.shiftKey && target) {
        const x = { kind: target.dataset.kind, index: Number(target.dataset.index) },
            at = multi.findIndex((y) => y.kind === x.kind && y.index === x.index);
        if (at >= 0) multi.splice(at, 1);
        else multi.push(x);
        selected = multi.at(-1) || null;
        draw();
        updateHistory();
        return;
    }
    if (!target && !e.target.dataset.scale) {
        scrubbing = true;
        seek(p.x / scale());
        $('timelineSvg').setPointerCapture(e.pointerId);
        markSelection();
        updateHistory();
        return;
    }
    if (
        target &&
        !e.ctrlKey &&
        !e.metaKey &&
        !multi.some(
            (x) => x.kind === target.dataset.kind && x.index === Number(target.dataset.index),
        )
    )
        multi = [];
    originalDown(e);
    if (drag?.kind === 'cue') drag.lane = cueLane(drag.index);
    draw();
    if (drag?.edge) {
        const chosen = multi.filter((x) => x.kind === 'note').map((x) => x.index);
        drag.indices = chosen.length ? chosen : notes.map((n, i) => i);
        drag.original = structuredClone(notes);
        drag.start = Math.min(...drag.indices.map((i) => notes[i].start));
        drag.end = Math.max(...drag.indices.map((i) => notes[i].end));
    }
    markSelection();
    updateHistory();
};
$('timelineSvg').onpointermove = (e) => {
    const p = point(e);
    if (!drag && !rightGesture && !scrubbing)
        $('timelineSvg').classList?.toggle(
            'boundary-hover',
            Boolean(connectedCueBoundary(cues, captionLanes(cues), p.x, scale(), p.y, cueY)),
        );
    if (restoreDrag !== null) {
        const t = Math.max(0, p.x / scale());
        restoreRange = { start: Math.min(t, restoreDrag), end: Math.max(t, restoreDrag) };
        $('timelineRestoreStart').value = restoreRange.start.toFixed(3);
        $('timelineRestoreEnd').value = restoreRange.end.toFixed(3);
        draw();
        return;
    }
    if (scrubbing) {
        if (e.buttons & 1) seek(p.x / scale());
        return;
    }
    if (rightGesture) {
        if (Math.abs(p.x - rightGesture.x) + Math.abs(p.y - rightGesture.y) < 6) return;
        rightGesture.moved = true;
        marquee = {
            x: Math.min(p.x, rightGesture.x),
            y: Math.min(p.y, rightGesture.y),
            width: Math.abs(p.x - rightGesture.x),
            height: Math.abs(p.y - rightGesture.y),
        };
        multi = [];
        for (const [kind, list] of [
            ['cue', cues],
            ['note', notes],
        ])
            for (let index = 0; index < list.length; index++) {
                const x = { kind, index },
                    r = itemRect(x);
                if (r && intersects(r, marquee)) multi.push(x);
            }
        selected = multi.at(-1) || null;
        draw();
        updateHistory();
        return;
    }
    if (drag?.boundary) {
        if (!(e.buttons & 1)) return;
        const { previous, next } = drag.boundary,
            a = gestureBefore.cues[previous],
            b = gestureBefore.cues[next];
        const at = Math.max(
            a.start + 0.04,
            Math.min(
                b.end - 0.04,
                snapTime(
                    p.x / scale(),
                    snapAnchors([
                        { kind: 'cue', index: previous },
                        { kind: 'cue', index: next },
                    ]),
                    8 / scale(),
                ),
            ),
        );
        cues[previous] = retimeCue(a, a.start, at);
        cues[next] = retimeCue(b, at, b.end);
        choose('cue', previous);
        draw();
        return;
    }
    if (drag?.band) {
        if (!e.buttons) return;
        const moved = moveTimelineItems(
            gestureBefore,
            drag.items,
            snappedDelta((e.clientX - drag.x) / scale(), drag.items),
        );
        notes = moved.notes;
        cues = moved.cues;
        if (selected) choose(selected.kind, selected.index);
        draw();
        return;
    }
    if (drag?.edge || drag?.cueEdge) {
        if (!e.buttons) return;
        const d = drag,
            edge = d.cueEdge || d.edge,
            items = d.indices.map((index) => ({ kind: d.cueEdge ? 'cue' : 'note', index })),
            raw = (edge === 'left' ? d.start : d.end) + (e.clientX - d.x) / scale(),
            delta =
                snapTime(raw, snapAnchors(items), 8 / scale()) -
                (edge === 'left' ? d.start : d.end),
            min = d.cueEdge ? 0.1 : 0.000001,
            start = edge === 'left' ? Math.max(0, Math.min(d.end - min, d.start + delta)) : d.start,
            end = edge === 'right' ? Math.max(d.start + min, d.end + delta) : d.end,
            factor = (end - start) / (d.end - d.start);
        if (d.cueEdge) {
            cues = structuredClone(d.original);
            for (const i of d.indices)
                cues[i] = retimeCue(
                    d.original[i],
                    start + (d.original[i].start - d.start) * factor,
                    start + (d.original[i].end - d.start) * factor,
                );
        } else {
            notes = structuredClone(d.original);
            const scaled = scaleNoteRange(
                d.indices.map((i) => d.original[i]),
                start,
                end,
            );
            d.indices.forEach((i, j) => (notes[i] = scaled[j]));
            $('timelineBpmFrom').value = notes.find((n) => n.tempo)?.tempo || 120;
            $('timelineBpmTo').value = $('timelineBpmFrom').value;
        }
        draw();
        return;
    }
    if (drag && multi.length > 1 && !drag.resize) {
        const delta = Math.max(
                -Math.min(
                    ...multi.map(
                        (x) =>
                            (x.kind === 'cue' ? gestureBefore.cues : gestureBefore.notes)[x.index]
                                .start,
                    ),
                ),
                snappedDelta((e.clientX - drag.x) / scale(), multi),
            ),
            pitch = -Math.round((e.clientY - drag.y) / drag.step);
        for (const x of multi) {
            const old = (x.kind === 'cue' ? gestureBefore.cues : gestureBefore.notes)[x.index];
            if (x.kind === 'cue')
                cues[x.index] = retimeCue(old, old.start + delta, old.end + delta);
            else
                notes[x.index] = {
                    ...old,
                    start: old.start + delta,
                    end: old.end + delta,
                    midi: Math.max(0, Math.min(127, old.midi + pitch)),
                };
        }
        draw();
        return;
    }
    if (drag) {
        const items = [{ kind: drag.kind, index: drag.index }],
            delta = snappedDelta((e.clientX - drag.x) / scale(), items),
            event = { clientX: drag.x + delta * scale(), clientY: e.clientY, buttons: e.buttons };
        if (drag.kind === 'cue' && Math.abs(e.clientY - drag.y) > 20)
            cues[drag.index].lane = Math.max(
                0,
                Math.min(7, drag.lane + Math.round((e.clientY - drag.y) / 70)),
            );
        originalMove(event);
        return;
    }
};
$('timelineSvg').onpointerup = (e) => {
    if (restoreDrag !== null) {
        restoreDrag = null;
        gestureBefore = null;
        return;
    }
    scrubbing = false;
    if (rightGesture) {
        const g = rightGesture;
        rightGesture = null;
        marquee = null;
        if (g.moved) {
            draw();
            suppressContext = true;
            updateHistory();
            return;
        }
        suppressContext = true;
        showContext(
            {
                clientX: g.clientX,
                clientY: g.clientY,
                screenClientY: g.screenClientY,
                target: g.target,
            },
            g.x / scale(),
        );
        return;
    }
    drag = null;
    if (gestureBefore) {
        const moved = cues.flatMap((cue, index) => {
            const before = gestureBefore.cues[index];
            return before &&
                (before.start !== cue.start || before.end !== cue.end || before.lane !== cue.lane)
                ? [index]
                : [];
        });
        if (avoidCaptionOverlaps(cues, moved).blocked) {
            cues = structuredClone(gestureBefore.cues);
            notes = structuredClone(gestureBefore.notes);
            toast(uiText('timeline.lanes.full'));
        }
    }
    const changed = gestureBefore && commit(gestureBefore);
    gestureBefore = null;
    if (changed) draw();
    else markSelection();
};
$('timelineSvg').onpointercancel = () => {
    restoreDrag = null;
    scrubbing = false;
    drag = null;
    rightGesture = null;
    marquee = null;
    if (gestureBefore) restore(gestureBefore);
    gestureBefore = null;
};
$('timelineSvg').onlostpointercapture = () => {
    if (drag || rightGesture || scrubbing) $('timelineSvg').onpointercancel();
};
let suppressContext = false;
$('timelineSvg').oncontextmenu = (e) => {
    e.preventDefault();
    if (suppressContext) {
        suppressContext = false;
        return;
    }
    if (!rightGesture) showContext(e, point(e).x / scale());
};
function addCue(t, kind) {
    if (kind === 'line-reset') {
        cues.push(rowReset(t));
        multi = [];
        choose('cue', cues.length - 1);
        return;
    }
    cues.push({
        text:
            kind === 'interlude'
                ? uiText('timeline.853874433c6f')
                : uiText('timeline.d857a721e439'),
        start: t,
        end: t + 3,
        matched: true,
        timing_source: 'manual',
        ...(kind === 'interlude' ? { kind } : kind === 'chorus' ? { chorus: true } : {}),
    });
    multi = [];
    choose('cue', cues.length - 1);
}
$('timelineSvg').ondblclick = (e) => {
    e.preventDefault?.();
    if (restoreMode || e.target.closest?.('[data-kind]')) return;
    const p = point(e);
    for (const [kind, list] of [
        ['cue', cues],
        ['note', notes],
    ])
        for (let index = 0; index < list.length; index++) {
            const r = itemRect({ kind, index });
            if (r && p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height)
                return;
        }
    multi = [];
    selected = null;
    draw();
    updateHistory();
};
function addNote(t, y) {
    const midi = Math.max(
        0,
        Math.min(127, Math.round(pitchBottom() + (280 + extraHeight() - y) / pitchStep())),
    );
    notes.push({ start: t, end: t + 0.5, midi });
    multi = [];
    choose('note', notes.length - 1);
}
function showContext(e, t) {
    menuTime = Math.max(0, t);
    const target = e.target?.closest?.('[data-kind]');
    if (
        target &&
        !multi.some(
            (x) => x.kind === target.dataset.kind && x.index === Number(target.dataset.index),
        )
    ) {
        multi = [];
        choose(target.dataset.kind, Number(target.dataset.index));
        draw();
    }
    const zone = target?.dataset.kind || timelineZone(point(e).y, extraHeight());
    if (!target && multi.some((x) => x.kind !== zone)) {
        multi = [];
        selected = null;
    }
    updateHistory();
    const menu = $('timelineContext');
    menu.innerHTML = '';
    const picked = () => multi.filter((x) => x.kind === 'cue' && !isRowReset(cues[x.index])),
        items = picked(),
        allBreak = items.length && items.every((x) => cues[x.index].lineBreak !== false);
    function button(parent, label, action, disabled = false, role = 'menuitem', checked) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = label;
        b.disabled = disabled;
        b.setAttribute('role', role);
        if (checked !== undefined) b.setAttribute('aria-checked', String(checked));
        b.onclick = () => {
            menu.hidden = true;
            try {
                Promise.resolve(action()).catch((e) => toast(e.message));
            } catch (e) {
                toast(e.message);
            }
        };
        parent.append(b);
        return b;
    }
    button(
        menu,
        uiText('timeline.cce6992d2c3e'),
        () => edit(() => deleteSelection()),
        !multi.length,
    );
    if (zone === 'cue')
        button(
            menu,
            uiText('timeline.7b22e7181bb2'),
            async () => {
                const index = selected?.kind === 'cue' ? selected.index : null;
                if (index === null) return;
                const original = structuredClone(cues[index]);
                try {
                    const value = await chooseCaptionSplit(original, menuTime);
                    if (!value) return;
                    edit(() => {
                        if (JSON.stringify(cues[index]) !== JSON.stringify(original))
                            throw Error(uiText('timeline.2142e8cc8904'));
                        cues.splice(
                            index,
                            1,
                            ...(value.keepText
                                ? splitCueKeepingText(original, value.time)
                                : splitCue(original, value.time, false, value.index)),
                        );
                        selected = null;
                        multi = [];
                    });
                } catch (err) {
                    toast(err.message);
                }
            },
            selected?.kind !== 'cue' || isRowReset(cues[selected.index]),
        );
    if (zone === 'note') {
        button(
            menu,
            uiText('timeline.2f3ab4ba5508'),
            () =>
                edit(() => {
                    notes = joinSelectedNotes(
                        notes,
                        multi.filter((x) => x.kind === 'note').map((x) => x.index),
                        'starts',
                    );
                }),
            multi.filter((x) => x.kind === 'note').length < 2,
        );
        button(
            menu,
            uiText('timeline.90fe00ad5a03'),
            () =>
                edit(() => {
                    notes = joinSelectedNotes(
                        notes,
                        multi.filter((x) => x.kind === 'note').map((x) => x.index),
                        'ends',
                    );
                }),
            multi.filter((x) => x.kind === 'note').length < 2,
        );
        button(menu, uiText('timeline.2cda85232522'), () =>
            edit(() => addNote(menuTime, point(e).y)),
        );
        button(
            menu,
            uiText('timeline.3f4fb4fa567f'),
            () =>
                edit(() => {
                    const i = selected?.kind === 'note' ? selected.index : null;
                    if (i === null) return;
                    notes.splice(i, 1, ...splitNote(notes[i], menuTime));
                    selected = null;
                    multi = [];
                }),
            selected?.kind !== 'note',
        );
    }
    button(menu, uiText('timeline.4b2f4857e5df'), copySelection, !multi.length);
    button(
        menu,
        uiText('timeline.afb0f66a6bdd'),
        () => pasteSelection(menuTime),
        !clipboard.length,
    );
    function group(label, disabled = false) {
        const holder = document.createElement('div');
        holder.className = 'timeline-submenu';
        const trigger = button(holder, label + '　▶', () => {}, disabled),
            panel = document.createElement('div');
        trigger.textContent = label;
        const arrow = document.createElement('span');
        arrow.textContent = '▶';
        arrow.setAttribute('aria-hidden', 'true');
        trigger.append(arrow);
        trigger.setAttribute('aria-haspopup', 'menu');
        trigger.setAttribute('aria-expanded', 'false');
        panel.setAttribute('role', 'menu');
        holder.append(panel);
        menu.append(holder);
        function open() {
            if (disabled) return;
            for (const h of menu.querySelectorAll('.timeline-submenu'))
                if (h !== holder) {
                    h.classList.remove('expanded');
                    h.querySelector('button').setAttribute('aria-expanded', 'false');
                }
            holder.classList.add('expanded');
            trigger.setAttribute('aria-expanded', 'true');
            const r = holder.getBoundingClientRect();
            panel.style.top =
                Math.max(
                    8 - r.top,
                    Math.min(
                        0,
                        window.innerHeight - r.top - panel.getBoundingClientRect().height - 8,
                    ),
                ) + 'px';
        }
        trigger.onclick = open;
        holder.onmouseenter = open;
        return panel;
    }
    if (zone === 'cue') {
        const addGroup = group(uiText('timeline.c9437030fc8e'));
        button(addGroup, uiText('timeline.c9437030fc8e'), () => edit(() => addCue(menuTime)));
        button(addGroup, uiText('timeline.9bc8baa3bba3'), () =>
            edit(() => addCue(menuTime, 'chorus')),
        );
        button(addGroup, uiText('timeline.e4e33f557427'), () =>
            edit(() => addCue(menuTime, 'interlude')),
        );
        button(addGroup, uiText('timeline.c4f9df9da62a'), () =>
            edit(() => addCue(menuTime, 'line-reset')),
        );
        button(
            addGroup,
            uiText('timeline.8c194a9c4b7e'),
            () => {
                if (selected?.kind !== 'note') return;
                $('timelineNoteLyric').type = 'text';
                $('timelineNoteLyric').dataset.mode = 'lyric';
                $('timelineNoteLyric').value = notes[selected.index].lyric || '';
                $('timelineLyricHeading').textContent = uiText('timeline.7797c558d335');
                $('timelineLyricLabel').hidden = false;
                $('timelinePitchLabel').hidden = !Number.isFinite(notes[selected.index].midi);
                $('timelineNoteLyric').focus();
            },
            selected?.kind !== 'note',
        );
        button(
            menu,
            (allBreak ? '✓ ' : '□ ') + uiText('timeline.cf50b42b7e66'),
            () =>
                edit(() => {
                    for (const x of picked()) cues[x.index].lineBreak = !allBreak;
                }),
            !items.length,
            'menuitemcheckbox',
            items.length &&
                items.some((x) => cues[x.index].lineBreak === false) &&
                !items.every((x) => cues[x.index].lineBreak === false)
                ? 'mixed'
                : Boolean(allBreak),
        );
        for (const [key, label] of [
            ['spaceBefore', uiText('timeline.04b3d7d6dc41')],
            ['spaceAfter', uiText('timeline.cabb4a003781')],
        ]) {
            const checked = items.length && items.every((x) => cues[x.index][key] === true);
            button(
                menu,
                (checked ? '✓ ' : '□ ') + label,
                () =>
                    edit(() => {
                        for (const x of picked()) cues[x.index][key] = !checked;
                    }),
                !items.length,
                'menuitemcheckbox',
                Boolean(checked),
            );
        }
    }
    const partGroup = group(uiText('timeline.2c77b78f1a38'), !multi.length);
    for (const part of [
        { id: '', symbol: uiText('timeline.868310e193d1'), name: '' },
        ...CAPTION_PARTS,
        { id: 'chorus', symbol: uiText('timeline.4fe37dba9ea7'), name: '' },
        { id: 'interlude', symbol: uiText('timeline.853874433c6f'), name: '' },
    ]) {
        const active =
            multi.length &&
            multi.every((x) => itemPart((x.kind === 'cue' ? cues : notes)[x.index]) === part.id);
        const choice = button(
            partGroup,
            (active ? '✓ ' : '') + part.symbol + ' ' + part.name,
            () =>
                edit(() => {
                    applyPart(part.id);
                }),
            !multi.length,
            'menuitemradio',
            Boolean(active),
        );
        if (part.color) {
            const swatch = document.createElement('span');
            swatch.className = 'part-swatch';
            swatch.style.background = part.color;
            swatch.setAttribute('aria-hidden', 'true');
            choice.prepend(swatch);
        }
    }
    if (zone === 'cue') {
        const laneGroup = group(uiText('timeline.f5b4c6bd52e7'), !items.length);
        for (const [label, delta] of [
            [uiText('timeline.5b04cf00debb'), -1],
            [uiText('timeline.b6ab48eea5be'), 1],
        ])
            button(
                laneGroup,
                label,
                () =>
                    edit(() => {
                        const lanes = captionLanes(cues);
                        for (const x of picked())
                            cues[x.index].lane = Math.max(0, Math.min(7, lanes[x.index] + delta));
                    }),
                !items.length,
            );
    }
    if (zone === 'note')
        button(
            menu,
            uiText('timeline.8c194a9c4b7e'),
            () => {
                if (selected?.kind !== 'note') return;
                $('timelineNoteLyric').type = 'text';
                $('timelineNoteLyric').dataset.mode = 'lyric';
                $('timelineNoteLyric').value = notes[selected.index].lyric || '';
                $('timelineLyricHeading').textContent = uiText('timeline.7797c558d335');
                $('timelineLyricLabel').hidden = false;
                $('timelinePitchLabel').hidden = false;
                $('timelineNoteLyric').focus();
            },
            selected?.kind !== 'note',
        );
    menu.onfocusout = (e) => {
        if (e.relatedTarget && !menu.contains(e.relatedTarget)) menu.hidden = true;
    };
    menu.onkeydown = (e) => {
        e.stopPropagation();
        if (e.key === 'Escape') {
            e.preventDefault();
            menu.hidden = true;
        }
        if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
            e.preventDefault();
            const parent =
                    e.target.getAttribute('aria-haspopup') === 'menu'
                        ? menu
                        : e.target.parentElement,
                buttons = [...parent.querySelectorAll('button:not(:disabled)')].filter(
                    (b) =>
                        b.getClientRects().length &&
                        (parent !== menu ||
                            b.parentElement === menu ||
                            b.parentElement.parentElement === menu),
                );
            const i = buttons.indexOf(e.target);
            buttons[
                (i + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
            ]?.focus();
        }
        if (e.key === 'ArrowRight' && e.target.getAttribute('aria-haspopup') === 'menu') {
            e.preventDefault();
            e.target.parentElement.onmouseenter();
            e.target.parentElement.querySelector('div button:not(:disabled)')?.focus();
        }
        if (e.key === 'ArrowLeft') {
            const holder = e.target.closest('.timeline-submenu');
            if (holder) {
                e.preventDefault();
                holder.classList.remove('expanded');
                holder.querySelector('button').focus();
            }
        }
    };
    menu.classList.toggle(
        'flip-submenu',
        e.clientX - $('timelineDialog').getBoundingClientRect().left >
            $('timelineDialog').getBoundingClientRect().width / 2,
    );
    menu.hidden = false;
    const menuY = e.screenClientY ?? e.clientY,
        r = $('timelineDialog').getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(e.clientX - r.left, r.width - 260)) + 'px';
    menu.style.top =
        Math.max(
            8,
            Math.min(
                menuY - r.top + $('timelineDialog').scrollTop,
                r.height - 420 + $('timelineDialog').scrollTop,
            ),
        ) + 'px';
    const menuHeight = menu.getBoundingClientRect().height;
    menu.style.top =
        Math.max(
            8,
            Math.min(
                menuY - r.top + $('timelineDialog').scrollTop,
                r.height - menuHeight - 16 + $('timelineDialog').scrollTop,
            ),
        ) + 'px';
    menu.querySelector('button:not(:disabled)')?.focus();
}
const updateFields = $('timelineUpdate').onclick;
for (const id of ['timelineUpdate', 'timelineAddNote', 'timelineAddCue', 'timelineTempoApply']) {
    const fn = $(id).onclick;
    $(id).onclick = () => edit(fn);
}
$('timelineDeleteCue').onclick = () => edit(() => deleteSelection('cue'));
$('timelineDeleteNote').onclick = () => edit(() => deleteSelection('note'));

$('timelineMenu').onclick = () => {
    const r = $('timelineMenu').getBoundingClientRect();
    showContext({ clientX: r.left, clientY: r.bottom }, previewTime());
};
$('timelineDialog').addEventListener('pointerdown', (e) => {
    if (!e.target.closest('#timelineContext,#timelineSvg,#timelineMenu'))
        $('timelineContext').hidden = true;
});

$('timelinePart').innerHTML =
    uiText('timeline.e176fb7bf77b') +
    [
        ...CAPTION_PARTS,
        { id: 'chorus', symbol: '', name: uiText('timeline.1b0875583e2b') },
        { id: 'interlude', symbol: '', name: uiText('timeline.4586be2981b8') },
    ]
        .map((p) => '<option value="' + p.id + '">' + p.symbol + ' ' + p.name + '</option>')
        .join('');
function itemPart(n) {
    return n.kind === 'interlude' ? 'interlude' : n.chorus ? 'chorus' : n.part || '';
}
function applyPart(value) {
    for (const x of multi) {
        const n = (x.kind === 'cue' ? cues : notes)[x.index];
        if (isRowReset(n)) continue;
        n.chorus = value === 'chorus';
        if (value === 'interlude') n.kind = 'interlude';
        else delete n.kind;
        n.part = ['chorus', 'interlude'].includes(value) ? '' : value;
    }
}
$('timelinePart').onchange = () => edit(() => applyPart($('timelinePart').value));
let typingBefore = null,
    typingTarget = null;
function applyLyricText(e) {
    if (!selected || e?.isComposing) return;
    const n = (selected.kind === 'cue' ? cues : notes)[selected.index],
        field =
            selected.kind === 'cue'
                ? 'text'
                : $('timelineNoteLyric').dataset.mode === 'pitch'
                  ? 'midi'
                  : 'lyric',
        value =
            field === 'midi'
                ? typedPitch($('timelineNoteLyric').value)
                : $('timelineNoteLyric').value;
    if (value === null) return;
    if (isRowReset(n) || n[field] === value) return;
    if (!typingBefore || typingTarget !== selected.kind + selected.index) {
        if (typingBefore) commit(typingBefore);
        typingBefore = snapshot();
        typingTarget = selected.kind + selected.index;
    }
    n[field] = value;
    alignmentChanged();
    if (selected.kind === 'cue') {
        delete n.words;
        delete n.ruby;
        delete n.rubySource;
    }
    draw();
}
$('timelineNoteLyric').oninput = applyLyricText;
$('timelineNoteLyric').addEventListener?.('compositionend', applyLyricText);
$('timelineNoteLyric').onblur = () => {
    if (typingBefore) commit(typingBefore);
    typingBefore = null;
    typingTarget = null;
    if (selected) choose(selected.kind, selected.index);
};

// Keep field edits and pointer edits on the same update/history path.
let numberBefore = null;
for (const id of ['timelineStart', 'timelineEnd', 'timelinePitch']) {
    $(id).oninput = () => {
        if (!selected) return;
        if (selected.kind === 'cue' && isRowReset(cues[selected.index]))
            $('timelineEnd').value = Number($('timelineStart').value) + 0.001;
        const a = Number($('timelineStart').value),
            b = Number($('timelineEnd').value);
        if (!Number.isFinite(a + b) || a < 0 || b <= a) return;
        if (!numberBefore) numberBefore = snapshot();
        alignmentChanged();
        updateFields();
    };
    $(id).onblur = () => {
        if (numberBefore) commit(numberBefore);
        numberBefore = null;
    };
    $(id).onchange = () => {
        if (selected && !numberBefore) $('timelineUpdate').onclick();
    };
}

let importedTracks = [],
    pendingNotes = [],
    pendingBounds = null,
    importTicket = 0,
    importConfirming = false;
function pendingOffset() {
    if (!pendingNotes.length) return 0;
    const time = Number($('timelineImportAt').value);
    return melodyOffset(
        pendingNotes,
        $('timelineImportMode').value || 'replace',
        Number.isFinite(time) && time >= 0 ? time : 0,
    );
}
function pendingMelodyEnd() {
    return pendingBounds ? pendingBounds.end + pendingOffset() : 0;
}
function importGhostHTML(px) {
    if (!pendingNotes.length) return '';
    const offset = pendingOffset();
    return (
        '<g id="timelineImportGhost" class="timeline-import-ghost" transform="translate(' +
        offset * px +
        uiText('timeline.42b5218e325b') +
        pendingNotes
            .map(
                (n) =>
                    '<rect x="' +
                    n.start * px +
                    '" y="' +
                    pitchY(n.midi) +
                    '" width="' +
                    Math.max(3, (n.end - n.start) * px) +
                    '" height="12"/><text x="' +
                    n.start * px +
                    '" y="' +
                    (pitchY(n.midi) - 4) +
                    '">' +
                    esc(n.lyric || '') +
                    '</text>',
            )
            .join('') +
        '</g>'
    );
}
function syncImportPreview(time = previewTime()) {
    if (!pendingNotes.length) return;
    const insert = $('timelineImportMode').value === 'insert';
    $('timelineImportFollow').disabled = !insert;
    $('timelineImportAt').disabled = !insert || $('timelineImportFollow').checked;
    if (insert && $('timelineImportFollow').checked && !importConfirming)
        $('timelineImportAt').value = Math.max(0, time).toFixed(3);
    const px = scale(),
        svg = $('timelineSvg'),
        ghost = $('timelineImportGhost');
    ghost?.setAttribute('transform', 'translate(' + pendingOffset() * px + ' 0)');
    const width = Math.max(700, (pendingMelodyEnd() + 5) * px);
    if (width > Number(svg.getAttribute?.('width') || 0)) svg.setAttribute('width', width);
}
function clearPendingImport(redraw = true) {
    importTicket++;
    importedTracks = [];
    pendingNotes = [];
    pendingBounds = null;
    importConfirming = false;
    for (const id of ['timelineMidiTrack', 'timelineImportTrack', 'timelineImportOptions'])
        $(id).hidden = true;
    if (redraw) draw();
}
function selectPendingTrack() {
    const track = importedTracks[Number($('timelineMidiTrack').value)];
    pendingNotes = track ? cleanMidiOverlaps(track.notes).notes : [];
    pendingBounds = pendingNotes.length
        ? { end: Math.max(...pendingNotes.map((n) => n.end)) }
        : null;
    draw();
}
// Suppress only the browser menu while preview editing is open. The timeline's
// own right-click menu and right-drag selection still receive their events.
document.addEventListener(
    'contextmenu',
    (event) => {
        if ($('timelineDialog').open) event.preventDefault();
    },
    true,
);

function showMidiRepairs(repairs) {
    $('timelineRepairs').hidden = !repairs.length;
    if (!repairs.length) return;
    $('timelineRepairs').open = true;
    $('timelineRepairSummary').textContent =
        uiText('timeline.5896c7d42790') + repairs.length + uiText('timeline.08579c35ccbf');
    const list = $('timelineRepairLocations');
    list.replaceChildren();
    for (const item of repairs) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent =
            uiText('timeline.1371a93356d6') +
            item.index +
            ' · ' +
            midiTime(item.start) +
            ' ～ ' +
            midiTime(item.end) +
            uiText('timeline.a3e196acc910') +
            item.midi +
            '：' +
            item.action;
        button.onclick = () => {
            seek(item.start);
            $('timelineViewport').scrollLeft = Math.max(0, item.start * scale() - 100);
            draw();
        };
        list.append(button);
    }
    toast(uiText('timeline.6f04544251db') + repairs.length + uiText('timeline.809784a7b45a'));
}
function repairMidi() {
    const before = snapshot(),
        result = cleanMidiOverlaps(notes);
    notes = result.notes;
    if (result.repairs.length) {
        selected = null;
        multi = [];
        commit(before);
        draw();
        showMidiRepairs(result.repairs);
    }
    return result;
}
$('timelineImport').onclick = () => {
    $('timelineMidiFile').value = '';
    if (!pendingNotes.length || $('timelineImportFollow').checked)
        $('timelineImportAt').value = previewTime().toFixed(3);
    $('timelineMidiFile').click();
};
$('timelineMidiFile').addEventListener('cancel', (e) => e.stopPropagation());
$('timelineMidiFile').onchange = async () => {
    const file = $('timelineMidiFile').files[0];
    if (!file) return;
    const token = serial,
        ticket = ++importTicket;
    try {
        if (file.size > 20 * 1024 ** 2) throw Error(uiText('timeline.0df63f438539'));
        const tracks = await melodyTracks(await file.arrayBuffer(), file.name, (text) =>
            api('/api/import/ustx', {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain' },
                body: text,
            }),
        );
        if (token !== serial || ticket !== importTicket || !$('timelineDialog').open) return;
        if (!tracks.length) throw Error(uiText('timeline.6b7e69abb62e'));
        importedTracks = tracks;
        $('timelineMidiTrack').innerHTML = tracks
            .map(
                (t, i) =>
                    '<option value="' +
                    i +
                    '">' +
                    esc(t.name) +
                    ' · ' +
                    t.notes.length +
                    uiText('timeline.21e795c44ae0'),
            )
            .join('');
        $('timelineMidiTrack').hidden = false;
        $('timelineImportTrack').hidden = false;
        $('timelineImportOptions').hidden = false;
        $('timelineMidiTrack').value = '0';
        selectPendingTrack();
    } catch (e) {
        if (token === serial && ticket === importTicket) toast(e.message);
    }
};
$('timelineImportTrack').onclick = async () => {
    syncImportPreview();
    const track = importedTracks[Number($('timelineMidiTrack').value)],
        token = serial,
        ticket = importTicket;
    if (!track) return;
    const mode = $('timelineImportMode').value || 'replace',
        time = Number($('timelineImportAt').value);
    if (!Number.isFinite(time) || time < 0) return toast(uiText('timeline.9cf377d64fdc'));
    const message =
        mode === 'insert'
            ? time.toFixed(3) + uiText('timeline.e35e2a5e228e')
            : uiText('timeline.43cd1c4b8485');
    importConfirming = true;
    try {
        if (notes.length && !(await confirmMenu(message))) return;
        if (token !== serial || ticket !== importTicket || !$('timelineDialog').open) return;
        const cleaned = cleanMidiOverlaps(track.notes),
            offset = melodyOffset(cleaned.notes, mode, time),
            placed = placeMelody(notes, track.notes, mode, time),
            reference = placeMelody(referenceNotes, track.notes, mode, time);
        edit(() => {
            notes = placed;
            referenceNotes = reference;
            selected = null;
            multi = [];
        });
        showMidiRepairs(
            cleaned.repairs.map((r) => ({ ...r, start: r.start + offset, end: r.end + offset })),
        );
        clearPendingImport();
        toast(uiText('timeline.d4811f3b8fe8'));
    } catch (e) {
        toast(e.message);
    } finally {
        importConfirming = false;
        if (token === serial) syncImportPreview();
    }
};
$('timelineExport').onclick = () => {
    try {
        repairMidi();
        if (!notes.length) throw Error(uiText('timeline.a97bee4bd445'));
        const url = URL.createObjectURL(new Blob([midiBytes(notes)], { type: 'audio/midi' })),
            a = document.createElement('a');
        a.href = url;
        a.download = 'SINGROOM-timeline.mid';
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
        toast(e.message);
    }
};

async function handleTimelineKey(e) {
    if (
        $('timelineTapDialog').open &&
        !e.repeat &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)
    ) {
        const id = {
            z: 'timelineTapStamp',
            x: 'timelineTapBack',
            d: 'timelineTapStart',
            k: 'timelineTapEnd',
        }[e.key.toLowerCase()];
        if (id) {
            e.preventDefault();
            e.stopPropagation();
            $(id).onclick();
            return;
        }
    }
    if (!$('timelineDialog').open || e.target.closest?.('#timelineContext,#timelineRubyPreview'))
        return;
    const action = timelineKeyAction(e);
    if (action === 'input' || action === 'pass') return;
    e.preventDefault();
    e.stopPropagation();
    if (action === 'play') {
        await togglePreview();
        return;
    }
    if (action === 'undo' || action === 'redo') {
        $(action === 'undo' ? 'timelineUndo' : 'timelineRedo').onclick();
        return;
    }
    if (action === 'selectAll') {
        multi = [
            ...cues.map((_, index) => ({ kind: 'cue', index })),
            ...notes.map((_, index) => ({ kind: 'note', index })),
        ];
        selected = multi.at(-1) || null;
        if (selected) choose(selected.kind, selected.index);
        draw();
        updateHistory();
        return;
    }
    if (action === 'copy') {
        copySelection();
        return;
    }
    if (action === 'paste') {
        pasteSelection(previewTime());
        return;
    }
    if (action === 'delete') {
        edit(() => deleteSelection());
        return;
    }
    if (!selected || !action.startsWith('Arrow')) return;
    const delta = (e.shiftKey ? 0.5 : 0.05) * (action === 'ArrowLeft' ? -1 : 1);
    edit(() => {
        const items = multi.length ? multi : [selected],
            shift = Math.max(
                -Math.min(...items.map((x) => (x.kind === 'cue' ? cues : notes)[x.index].start)),
                delta,
            );
        for (const x of items) {
            const n = (x.kind === 'cue' ? cues : notes)[x.index];
            if (['ArrowLeft', 'ArrowRight'].includes(action)) {
                if (x.kind === 'cue') moveCue(n, n.start + shift, n.end + shift);
                else {
                    n.start += shift;
                    n.end += shift;
                }
            } else {
                const step = action === 'ArrowUp' ? 1 : -1;
                if (x.kind === 'note') n.midi = Math.max(0, Math.min(127, n.midi + step));
                else n.lane = Math.max(0, Math.min(7, cueLane(x.index) - step));
            }
        }
    });
    if (selected) choose(selected.kind, selected.index);
}
$('timelineDialog').addEventListener('keydown', handleTimelineKey, true);

function resetTimelineAlignment() {
    resetAlignmentUI({
        cues: () => cues.filter((c) => !isRowReset(c)),
        scale: () => 1,
        offset: () => 0,
        source: () => context.source(),
        vocals: () => context.vocals?.(),
        metadata: () => alignmentMetadata,
        apply: (result, aligned) =>
            edit(() => {
                cues = [...result.lines.map(captionWithRuby), ...cues.filter(isRowReset)].sort(
                    (a, b) => a.start - b.start,
                );
                alignmentMetadata = result.metadata;
                selected = null;
                multi = [];
                refreshAnalysis();
            }),
    });
}
function refreshAnalysis() {
    const box = $('alignmentReview');
    box.replaceChildren();
    const onlyReview = $('alignmentOnlyReview').checked;
    let lineCount = 0;
    let reviewCount = 0;
    for (const [i, c] of cues.entries()) {
        if (isRowReset(c)) continue;
        const interlude = c.kind === 'interlude';
        const needsReview = !interlude &&
            (c.timing_preserved || c.matched === false || c.status === 'partial');
        if (!interlude) lineCount++;
        if (needsReview) reviewCount++;
        if (onlyReview && !needsReview) continue;
        const row = document.createElement('section');
        row.className = 'alignment-review-row';
        const jump = document.createElement('button');
        jump.type = 'button';
        jump.textContent = i + 1 + '　' + (c.text || uiText('timeline.853874433c6f'));
        jump.onclick = () => {
            choose('cue', i);
            if (Number.isFinite(c.start)) seek(c.start);
            $('timelineSyncDialog').close();
            draw();
        };
        const score = document.createElement('strong');
        score.className =
            needsReview ? 'confidence-warning'
                : Number.isFinite(c.confidence)
                  ? 'confidence-score'
                  : 'confidence-score confidence-unrated';
        score.textContent = interlude ? uiText('alignDesk.interlude') :
            (Number.isFinite(c.confidence)
                ? Math.round(c.confidence * 100) + '%'
                : uiText('timeline.6f92c10f995a')) +
            (c.matched === false
                ? uiText('timeline.4830d50c634c')
                : c.status === 'partial'
                  ? uiText('timeline.d606a866b5d3')
                  : '');
        row.append(jump, score);
        if (c.words?.length) {
            const details = document.createElement('details'),
                summary = document.createElement('summary');
            summary.textContent = uiText('timeline.088aa0aa3f3a');
            details.append(summary);
            for (const w of c.words) {
                const unit = document.createElement('span');
                unit.className = 'confidence-word';
                unit.textContent =
                    (w.surface || w.text) +
                    ' ' +
                    (Number.isFinite(w.confidence)
                        ? Math.round(w.confidence * 100) + '%'
                        : uiText('timeline.6f92c10f995a')) +
                    (w.matched === false ? uiText('timeline.c46160611b8a') : '');
                details.append(unit);
            }
            row.append(details);
        }
        box.append(row);
    }
    $('alignmentReviewCount').textContent = uiText('alignDesk.count', [lineCount, reviewCount]);
    if (!box.childElementCount) box.textContent = uiText('alignDesk.empty');
}
$('alignmentOnlyReview').onchange = refreshAnalysis;
$('timelineSyncOpen').onclick = () => {
    $('timelineSyncPanel').hidden = false;
    refreshAnalysis();
    $('timelineSyncDialog').showModal();
};
$('timelineOffsetApply').onclick = () => {
    const delta = Number($('timelineOffset').value);
    if (!Number.isFinite(delta)) return;
    try {
        edit(() => {
            if (cues.some((c) => Number.isFinite(c.start) && c.start + delta < 0))
                throw Error(uiText('timeline.cb49ded98d6f'));
            cues = cues.map((c) => shiftTiming(c, 1, delta));
        });
        $('timelineOffset').value = 0;
    } catch (e) {
        toast(e.message);
    }
};
$('timelineRestore').onclick = () => {
    if (restoreMode && !restoreRange) return toast(uiText('timeline.e361cc118f57'));
    try {
        edit(() => {
            notes = restoreMelodyRange(
                notes,
                referenceNotes,
                Number($('timelineRestoreStart').value),
                Number($('timelineRestoreEnd').value),
            );
            multi = [];
            selected = null;
        });
        restoreMode = false;
        restoreRange = null;
        $('timelineRestoreSelection').hidden = true;
        draw();
    } catch (e) {
        toast(e.message);
    }
};
function tapLabel() {
    const rows = cues.filter((c) => !isRowReset(c)),
        c = rows[tapIndex];
    $('timelineTapLine').textContent = c
        ? tapIndex +
          1 +
          ' / ' +
          rows.length +
          '　' +
          c.text +
          uiText('timeline.aa3f802d923d') +
          (c.start ?? '—') +
          uiText('timeline.7c13117fdfde') +
          (c.end ?? '—')
        : uiText('timeline.fa88fb26ddfc');
}
function tapStamp(part, advance = true) {
    try {
        edit(() =>
            stampRow(
                cues.filter((c) => !isRowReset(c)),
                tapIndex,
                part,
                previewTime(),
            ),
        );
        if (advance) tapIndex++;
        tapPart = 'start';
        tapLabel();
        return true;
    } catch (e) {
        toast(e.message);
        return false;
    }
}
let tapPreviewHomes = [];
function moveTapPreview(intoTap) {
    const audio = $('timelineAudio'),
        resume = hasSource && !audio.paused,
        token = serial,
        time = audio.currentTime;
    // Normal reparenting refreshes native media controls when crossing modal
    // inert boundaries. State-preserving moveBefore left them blank in Edge.
    const move = (parent, node, next = null) => parent?.insertBefore?.(node, next);
    if (intoTap && !tapPreviewHomes.length) {
        for (const [nodeId, slotId] of [
            ['timelineSharedPreview', 'timelineTapPreviewSlot'],
            ['timelineTransportSlot', 'timelineTapTransportSlot'],
        ]) {
            const node = $(nodeId);
            tapPreviewHomes.push({ node, parent: node.parentNode, next: node.nextSibling });
            move($(slotId), node);
        }
    } else if (!intoTap) {
        for (const { node, parent, next } of tapPreviewHomes)
            move(parent, node, next?.parentNode === parent ? next : null);
        tapPreviewHomes = [];
    }
    // Older browsers may pause a media element on reparenting. Preserve this one
    // transport rather than creating a second player or resetting its source.
    if (resume)
        Promise.resolve()
            .then(async () => {
                if (token !== serial || !$('timelineDialog').open) return;
                if (audio.paused) {
                    audio.currentTime = time;
                    await audio.play();
                }
                syncPreviewVisual(previewTime(), true);
            })
            .catch((e) => toast(userMessage(e)));
}
$('timelineTapOpen').onclick = () => {
    $('timelineTapPanel').hidden = false;
    tapLabel();
    $('timelineTapDialog').showModal();
    moveTapPreview(true);
};
$('timelineTapDialog').addEventListener('close', () => moveTapPreview(false));
$('timelineTapStart').onclick = () => tapStamp('start');
$('timelineTapEnd').onclick = () => tapStamp('end');
$('timelineTapStamp').onclick = () => {
    const mode = $('timelineTapMode').value || 'combined';
    if (mode !== 'combined') return tapStamp(mode);
    if (tapPart === 'start') {
        if (tapStamp('start', false)) tapPart = 'end';
    } else tapStamp('end');
};
$('timelineTapBack').onclick = () => {
    tapIndex = Math.max(0, tapIndex - 1);
    tapPart = 'start';
    tapLabel();
};
$('timelineTapRestart').onclick = () => {
    tapIndex = 0;
    tapPart = 'start';
    seek(0);
    tapLabel();
};
$('timelineTapMode').onchange = $('timelineTapRestart').onclick;

$('timelineRestoreMode').onclick = () => {
    restoreMode = true;
    restoreRange = null;
    restoreDrag = null;
    $('timelineRestoreSelection').hidden = false;
    $('timelineStatus').textContent = uiText('timeline.fe455e4833aa');
};
$('timelineRestoreCancel').onclick = () => {
    restoreMode = false;
    restoreRange = null;
    restoreDrag = null;
    $('timelineRestoreSelection').hidden = true;
    draw();
};
$('timelineTapDialog').addEventListener('keydown', handleTimelineKey, true);

const readingRoot = $('timelineRubyPreview'),
    readingIn = readingRoot.onfocusin,
    readingOut = readingRoot.onfocusout;
readingRoot.onfocusin = readingRoot.onfocusout = null;
readingRoot.addEventListener('focusin', readingIn);
readingRoot.addEventListener('focusout', readingOut);
for (const [id, panel] of [
    ['timelineSyncDialog', 'timelineSyncPanel'],
    ['timelineTapDialog', 'timelineTapPanel'],
])
    $(id).addEventListener('close', () => ($(panel).hidden = true));

registerDialogState($('timelineDialog'), () => ({ ...snapshot(), reference: referenceNotes }));

function cueStretchIndices() {
    if (multi.length && multi.every((x) => x.kind === 'cue' && isRowReset(cues[x.index])))
        return [];
    const selected = multi
        .filter((x) => x.kind === 'cue' && !isRowReset(cues[x.index]))
        .map((x) => x.index);
    return selected.length
        ? selected
        : cues
              .map((c, i) => i)
              .filter(
                  (i) =>
                      !isRowReset(cues[i]) &&
                      Number.isFinite(cues[i].start) &&
                      Number.isFinite(cues[i].end),
              );
}
function noteStretchIndices() {
    const chosen = multi.filter((x) => x.kind === 'note').map((x) => x.index);
    return chosen.length ? chosen : notes.map((_, i) => i);
}
function bandGrip(p) {
    for (const kind of ['cue', 'note']) {
        const indices = kind === 'cue' ? cueStretchIndices() : noteStretchIndices(),
            list = kind === 'cue' ? cues : notes;
        if (!indices.length) continue;
        const picked = multi.filter((x) => x.kind === 'cue' && !isRowReset(cues[x.index])),
            y =
                kind === 'cue'
                    ? picked.length
                        ? Math.max(...picked.map((x) => cueY(x.index))) + 47
                        : 100 + (cueRows() - 1) * 70 + 47
                    : 340 + extraHeight();
        if (p.y < y - 4 || p.y > y + 22) continue;
        const a = Math.min(...indices.map((i) => list[i].start)) * scale(),
            b = Math.max(...indices.map((i) => list[i].end)) * scale();
        if (Math.min(Math.abs(p.x - a), Math.abs(p.x - b)) <= 10)
            return { kind, edge: Math.abs(p.x - a) <= Math.abs(p.x - b) ? 'left' : 'right' };
    }
    return null;
}
function snapAnchors(excluded) {
    const skip = new Set(excluded.map((x) => x.kind + ':' + x.index));
    return [
        0,
        previewTime(),
        ...cues.flatMap((c, i) =>
            skip.has('cue:' + i) ? [] : isRowReset(c) ? [c.start] : [c.start, c.end],
        ),
        ...notes.flatMap((n, i) => (skip.has('note:' + i) ? [] : [n.start, n.end])),
    ];
}
function snappedDelta(delta, items) {
    const edges = items.flatMap((x) => {
        const n = (x.kind === 'cue' ? gestureBefore.cues : gestureBefore.notes)[x.index];
        return isRowReset(n) ? [n.start] : [n.start, n.end];
    });
    return snapMove(delta, edges, snapAnchors(items), 8 / scale());
}
$('timelineViewport').addEventListener(
    'wheel',
    (e) => {
        if (!$('timelineWheel').checked || e.ctrlKey || e.metaKey) return;
        e.preventDefault();
        if (e.altKey) $('timelineViewport').scrollTop += e.deltaY || e.deltaX;
        else $('timelineViewport').scrollLeft += e.deltaY || e.deltaX;
    },
    { passive: false },
);
$('timelineMainPreview').onchange = () => {
    if (!$('timelineMainPreview').checked) stopTimelinePreview();
};

$('timelineImportMode').onchange = () => draw();
$('timelineImportFollow').onchange = () => draw();
$('timelineImportAt').oninput = () => draw();
$('timelineMidiTrack').onchange = selectPendingTrack;
$('timelineImportCancel').onclick = () => clearPendingImport();
