import { t as uiText } from './i18n.js';
// SPDX-License-Identifier: GPL-3.0-only
export function typedPitch(value) {
    if (String(value).trim() === '' || !Number.isFinite(Number(value))) return null;
    return Math.max(0, Math.min(127, Math.round(Number(value))));
}
export function noteFieldPresentation(kind, item) {
    if (kind === 'cue')
        return {
            label: uiText('timeline-preview-model.e0f0e1aba2f6'),
            value: item.text || '',
            asPitch: false,
            showPitch: false,
            showMain: true,
        };
    const pitch = Number.isFinite(item.midi),
        lyrics = Boolean(String(item.lyric || '').trim());
    return {
        label: lyrics
            ? uiText('timeline-preview-model.7797c558d335')
            : uiText('timeline-preview-model.dfe2ea8a1d91'),
        value: lyrics ? item.lyric : pitch ? String(item.midi) : '',
        asPitch: !lyrics && pitch,
        showPitch: lyrics && pitch,
        showMain: lyrics || pitch,
    };
}
export function zoomScroll(time, oldScale, newScale, scrollLeft, width) {
    const x = time * oldScale - scrollLeft,
        anchor = x >= 0 && x <= width ? x : width / 2;
    return Math.max(0, time * newScale - anchor);
}
export function visualClock(time, offset = 0, duration = 0, loop = false) {
    const raw = time + (Number(offset) || 0),
        at = Math.max(0, raw);
    return {
        time:
            duration > 0
                ? loop
                    ? at % duration
                    : Math.min(at, Math.max(0, duration - 0.001))
                : at,
        play: raw >= 0 && (loop || !duration || raw < duration),
    };
}
export async function resolveTimelineSource(context, mode) {
    let result;
    if (mode === 'vocals') {
        const value = await context.vocals?.();
        if (!value) throw Error(uiText('timeline-preview-model.75d4b6f4a8b3'));
        result = typeof value === 'string' ? { type: 'file', url: value } : value;
    } else if (mode === 'accompaniment') result = await (context.playback || context.source)();
    else result = await context.source();
    if (result?.type !== 'file' || !/^\/(media|backgrounds)\//.test(result.url || ''))
        throw Error(uiText('timeline-preview-model.4eb1765adfd4'));
    return result;
}
export function timelineKeyAction(e) {
    const el = e.target.closest?.('input,textarea,[contenteditable]');
    const input =
        Boolean(el) &&
        (el.tagName === 'TEXTAREA' ||
            el.isContentEditable ||
            el.getAttribute?.('contenteditable') === 'true' ||
            (el.tagName === 'INPUT' &&
                ![
                    'checkbox',
                    'radio',
                    'range',
                    'file',
                    'button',
                    'submit',
                    'reset',
                    'color',
                ].includes(el.type)));
    if (input && !(el.type === 'number' && (e.code === 'Space' || e.key === ' '))) return 'input';
    if (e.key === 'Tab' || e.key === 'Escape') return 'pass';
    if (e.repeat && !['ArrowUp', 'ArrowDown'].includes(e.key)) return 'block';
    if ((e.ctrlKey || e.metaKey) && ['z', 'y', 'c', 'v', 'a'].includes(e.key.toLowerCase()))
        return e.key.toLowerCase() === 'z'
            ? e.shiftKey
                ? 'redo'
                : 'undo'
            : { y: 'redo', c: 'copy', v: 'paste', a: 'selectAll' }[e.key.toLowerCase()];
    if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.code === 'Space' || e.key === ' ') return 'play';
        if (e.key === 'Delete') return 'delete';
        if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return e.key;
    }
    return e.target.closest?.(
        'button,select,audio,video,input[type="range"],input[type="checkbox"],input[type="radio"],input[type="file"]',
    )
        ? 'block'
        : 'pass';
}
