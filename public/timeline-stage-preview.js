// SPDX-License-Identifier: GPL-3.0-only
import { $, channel, db } from './shared.js';
import { rollingItems, renderRollingItems } from './rolling-lyrics.js';
import { visualClock } from './timeline-preview-model.js';

let sender = null,
    sequence = 0,
    lastSend = -Infinity,
    receiver = null;
const textFields = [
    'text',
    'surface',
    'reading',
    'start',
    'end',
    'matched',
    'timing_preserved',
    'displayMatched',
];
const pick = (x, keys) =>
    Object.fromEntries(keys.filter((k) => x[k] !== undefined).map((k) => [k, x[k]]));
function segment(c) {
    return {
        ...pick(c, [
            'text',
            'start',
            'end',
            'chorus',
            'section',
            'part',
            'spaceBefore',
            'spaceAfter',
            'timing_preserved',
            'displayMatched',
        ]),
        ruby: c.ruby?.map((p) => pick(p, ['text', 'reading'])),
        words: c.words?.map((w) => ({
            ...pick(w, textFields),
            ruby: w.ruby?.map((p) => pick(p, ['text', 'reading'])),
        })),
    };
}
export function sendTimelinePreview({ cues, time, visual, playing, rate }) {
    if (performance.now() - lastSend < 120) return;
    lastSend = performance.now();
    sender ||= crypto.randomUUID();
    const items = rollingItems(
        [...cues].sort((a, b) => a.start - b.start),
        time,
    );
    const data = {
        type: 'preview',
        session: sender,
        sequence: ++sequence,
        time,
        playing,
        rate,
        visual,
        items: {
            interlude: items.interlude,
            slots: items.slots.map((x) =>
                x
                    ? {
                          opacity: x.opacity,
                          cue: { ...segment(x.cue), segments: x.cue.segments.map(segment) },
                      }
                    : null,
            ),
        },
    };
    if (JSON.stringify(data).length > 80000) return;
    receiver?.(data);
    channel.postMessage(data);
}
export function stopTimelinePreview() {
    if (!sender) return;
    const data = { type: 'preview', session: sender, sequence: ++sequence, stop: true };
    receiver?.(data);
    channel.postMessage(data);
    sender = null;
    lastSend = -Infinity;
}

// A visual-only overlay. It never changes the Player's song, queue, clock or audio.
export function configureStagePreview(canShow) {
    const stage = $('stage');
    if (!stage) return;
    const root = document.createElement('div');
    root.id = 'timelineMainStage';
    root.hidden = true;
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    const lyrics = document.createElement('div');
    lyrics.className = 'timeline-main-lyrics';
    root.append(video, lyrics);
    stage.append(root);
    let frame = null,
        received = 0,
        lastURL = '',
        active = null,
        lastSequence = 0;
    const closed = new Set();
    receiver = (data) => {
        if (
            !data ||
            typeof data.session !== 'string' ||
            !Number.isSafeInteger(data.sequence) ||
            closed.has(data.session)
        )
            return;
        if (data.session === active && data.sequence <= lastSequence) return;
        if (data.stop) {
            closed.add(data.session);
            if (closed.size > 30) closed.delete(closed.values().next().value);
            if (active === data.session) {
                frame = null;
                root.hidden = true;
                video.pause();
                video.removeAttribute('src');
                lastURL = '';
            }
            return;
        }
        if (
            !Number.isFinite(data.time) ||
            data.time < 0 ||
            !data.items ||
            !Array.isArray(data.items.slots) ||
            data.items.slots.length > 3
        )
            return;
        active = data.session;
        lastSequence = data.sequence;
        frame = data;
        received = performance.now();
    };
    const timer = setInterval(() => {
        if (!frame || performance.now() - received > 2000 || !canShow()) {
            root.hidden = true;
            video.pause();
            return;
        }
        root.hidden = false;
        const t =
            frame.time +
            (frame.playing ? ((performance.now() - received) / 1000) * (frame.rate || 1) : 0);
        renderRollingItems(lyrics, frame.items, t, true);
        lyrics.style.fontFamily = 'var(--lyric-font)';
        lyrics.style.color = db.settings.lyricColor || '#ff0000';
        const visual = frame.visual,
            url = /^\/(media|backgrounds|standby-videos)\/[^?#]+$/.test(visual?.url || '')
                ? visual.url
                : '';
        video.hidden = !url;
        if (url !== lastURL) {
            video.pause();
            lastURL = url;
            if (url) {
                video.src = url;
                video.load();
            } else video.removeAttribute('src');
        }
        if (!url || !video.readyState) return;
        const point = visualClock(t, visual.offset, video.duration, visual.loop);
        if (Math.abs(video.currentTime - point.time) > 0.12) video.currentTime = point.time;
        video.playbackRate = Math.max(0.25, Math.min(4, frame.rate || 1));
        if (frame.playing && point.play) {
            if (video.paused) video.play().catch(() => {});
        } else video.pause();
    }, 40);
    window.addEventListener('pagehide', () => {
        clearInterval(timer);
        video.pause();
    });
    return (data) => receiver(data);
}
export function receiveTimelinePreview(data) {
    receiver?.(data);
}
window.addEventListener('pagehide', stopTimelinePreview);
