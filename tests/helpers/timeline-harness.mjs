import { kanjiRuby } from '../../public/ruby-parts.js';
import {
    isRowReset,
    rowReset,
    snapTime,
    snapMove,
    joinSelectedNotes,
    connectedCueBoundary,
} from '../../public/timeline-operations.js';
import { splitNote, restoreMelodyRange, timelineZone } from '../../public/timeline-tools-model.js';
import { stampRow } from '../../public/tap-sync-model.js';
import { shiftTiming } from '../../public/alignment-model.js';
// SPDX-License-Identifier: GPL-3.0-only
import {
    typedPitch,
    noteFieldPresentation,
    zoomScroll,
    visualClock,
    resolveTimelineSource,
    timelineKeyAction,
} from '../../public/timeline-preview-model.js';
import { readingEditorHTML, editCaptionReading } from '../../public/caption-reading-editor.js';
import { captionReading, captionWithRuby } from '../../public/caption-edit.js';
import { rubyHTML } from '../../public/model.js';
import { selectOutput, userMessage } from '../../public/user-errors.js';
import { cleanMidiOverlaps, midiBytes, midiTime } from '../../public/midi-model.js';
import { parseMIDI } from '../../public/engine.js';
import { melodyTracks, placeMelody, melodyOffset } from '../../public/melody-import.js';
import { CAPTION_PARTS, captionPart, captionLanes } from '../../public/caption-parts.js';
import { avoidCaptionOverlaps } from '../../public/timeline-lanes.js';
import fs from 'node:fs';
import vm from './editor-vm.mjs';
import { retimeNotes, scaleNoteRange } from '../../public/timeline-model.js';
import {
    TimelineHistory,
    retimeCue,
    splitCue,
    pasteItems,
    intersects,
    moveTimelineItems,
} from '../../public/timeline-edit-model.js';
export const notes = [
    { start: 2, end: 3, midi: 60, tempo: 120, lyric: 'あ' },
    { start: 4, end: 6, midi: 62, tempo: 60, lyric: 'い' },
];
export function timelineHarness() {
    const elements = new Map();
    const $ = (id) => {
        if (!elements.has(id))
            elements.set(id, {
                value: '',
                addEventListener() {},
                style: {},
                dataset: {},
                textContent: '',
                replaceChildren() {},
                append() {},
                setAttribute() {},
                removeAttribute() {},
                setPointerCapture() {},
                focus() {},
                showModal() {
                    this.open = true;
                },
                close() {
                    this.open = false;
                },
                pause() {},
                getBoundingClientRect() {
                    return { left: 0, top: 0, width: 700, height: 400 };
                },
            });
        return elements.get(id);
    };
    $('timelineZoom').value = '45';
    $('subtitleX').value = '50';
    $('subtitleBottom').value = '3';
    $('timelineAudio').duration = 0;
    const audio = {
        state: 'running',
        resume: async () => {},
        createOscillator: () => ({
            connect() {
                return { connect() {} };
            },
            start() {},
        }),
        createGain: () => ({
            gain: { value: 0, cancelScheduledValues() {}, setTargetAtTime() {} },
            connect() {},
        }),
    };
    const ctx = {
        kanjiRuby,
        isRowReset,
        rowReset,
        snapTime,
        snapMove,
        joinSelectedNotes,
        connectedCueBoundary,
        sendTimelinePreview() {},
        stopTimelinePreview() {},
        touchDialog() {},
        registerDialogState() {},
        dialogChanged() {
            return true;
        },
        splitNote,
        restoreMelodyRange,
        timelineZone,
        stampRow,
        shiftTiming,
        resetAlignmentUI() {},
        alignmentChanged() {},
        confidence: () => 'confidence',
        typedPitch,
        noteFieldPresentation,
        zoomScroll,
        visualClock,
        resolveTimelineSource,
        timelineKeyAction,
        readingEditorHTML,
        editCaptionReading,
        captionWithRuby,
        captionReading,
        rubyHTML,
        selectOutput,
        userMessage,
        cleanMidiOverlaps,
        midiBytes,
        midiTime,
        parseMIDI,
        melodyTracks,
        placeMelody,
        melodyOffset,
        confirmMenu: async () => true,
        CAPTION_PARTS,
        captionPart,
        captionLanes,
        avoidCaptionOverlaps,
        $,
        documentHandlers: {},
        document: {
            addEventListener(type, listener) {
                ctx.documentHandlers[type] = listener;
            },
            createElement: () => ({ setAttribute() {} }),
        },
        TimelineHistory,
        retimeCue,
        splitCue,
        pasteItems,
        intersects,
        moveTimelineItems,
        db: { settings: {} },
        retimeNotes,
        scaleNoteRange,
        structuredClone,
        AudioContext: function () {
            return audio;
        },
        GuideAudio: class {
            stop() {}
        },
        esc: String,
        renderRolling() {},
        toast() {},
        setInterval: () => 1,
        clearInterval() {},
        performance: { now: () => 0 },
        runJob() {},
        fetch() {
            throw Error('unexpected');
        },
    };
    $('timelineDialog').addEventListener = () => {};
    vm.createContext(ctx);
    vm.runInContext(
        fs
            .readFileSync(new URL('../../public/timeline.js', import.meta.url), 'utf8')
            .replace(/^import[\s\S]*?;\r?\n/gm, '')
            .replaceAll('export ', ''),
        ctx,
    );
    let saved;
    ctx.configureTimeline({
        notes: () => notes,
        cues: () => [],
        source: async () => {
            throw Error('no audio');
        },
        apply: (n, c) => (saved = JSON.parse(JSON.stringify({ notes: n, cues: c }))),
    });
    return { ctx, $, saved: () => saved };
}
