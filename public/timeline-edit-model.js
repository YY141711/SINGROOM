// SPDX-License-Identifier: GPL-3.0-only
import { kanjiRuby } from './ruby-parts.js';
// Editing snapshots contain only the editor's working copy, never library/player state.
export class TimelineHistory {
    constructor(limit = 100) {
        this.limit = limit;
        this.undoStack = [];
        this.redoStack = [];
    }
    reset() {
        this.undoStack = [];
        this.redoStack = [];
    }
    record(before, after) {
        if (JSON.stringify(before) === JSON.stringify(after)) return false;
        this.undoStack.push(structuredClone(before));
        if (this.undoStack.length > this.limit) this.undoStack.shift();
        this.redoStack = [];
        return true;
    }
    undo(current) {
        if (!this.undoStack.length) return null;
        this.redoStack.push(structuredClone(current));
        return this.undoStack.pop();
    }
    redo(current) {
        if (!this.redoStack.length) return null;
        this.undoStack.push(structuredClone(current));
        return this.redoStack.pop();
    }
}
export function retimeCue(c, start, end) {
    if (c.kind === 'line-reset') return { ...structuredClone(c), start, end: start + 0.001 };
    const result = structuredClone(c),
        old = c.start,
        span = c.end - old,
        factor = span > 0 ? (end - start) / span : 1;
    for (const w of result.words || [])
        for (const p of [w, ...(w.mora || []), ...(w.phonemes || [])])
            for (const k of ['start', 'end'])
                if (Number.isFinite(p[k])) p[k] = start + (p[k] - old) * factor;
    if (Number.isFinite(result.displayAt))
        result.displayAt = Math.max(0, Math.min(start, start + (result.displayAt - old) * factor));
    return { ...result, start, end, matched: true, timing_source: 'manual' };
}
export function splitCueKeepingText(cue, time) {
    if (!Number.isFinite(time) || time <= cue.start || time >= cue.end || cue.kind === 'line-reset')
        throw Error('Choose a time inside the caption');
    return [retimeCue(cue, cue.start, time), { ...retimeCue(cue, time, cue.end), lineBreak: true }];
}
export function splitCue(c, time, lineBreak = false, textIndex) {
    if (!Number.isFinite(time) || time <= c.start + 0.04 || time >= c.end - 0.04)
        throw Error('字幕の内側にカーソルを置いて分割してください');
    const text = Array.from(c.text || ''),
        at =
            textIndex ??
            Math.max(
                1,
                Math.min(
                    text.length - 1,
                    Math.round((text.length * (time - c.start)) / (c.end - c.start)),
                ),
            );
    if (!Number.isInteger(at) || at < 1 || at >= text.length)
        throw Error('文章の内側で分割位置を選んでください');
    if (text.length < 2) throw Error('2文字以上の字幕を分割できます');
    const halves = [
        { ...structuredClone(c), text: text.slice(0, at).join(''), end: time },
        { ...structuredClone(c), text: text.slice(at).join(''), start: time },
    ];
    halves[1].lineBreak = Boolean(lineBreak);
    halves[0].spaceAfter = false;
    halves[1].spaceBefore = false;
    const readingParts =
        c.ruby?.map((p) => p.text).join('') === c.text
            ? c.ruby
            : c.words?.map((w) => w.surface ?? w.text ?? '').join('') === c.text
              ? c.words.map((w) => ({ text: w.surface ?? w.text, reading: w.reading }))
              : [];
    halves.forEach((h) => delete h.ruby);
    const ruby = [[], []],
        candidates = [];
    let offset = 0;
    for (const part of readingParts) {
        const chars = Array.from(part.text),
            cut = at - offset;
        if (cut <= 0) ruby[1].push(structuredClone(part));
        else if (cut >= chars.length) ruby[0].push(structuredClone(part));
        else {
            const pieces = kanjiRuby(part.text, part.reading),
                left = [],
                right = [];
            let within = 0;
            for (const p of pieces) {
                const written = Array.from(p.text),
                    boundary = cut - within;
                if (boundary <= 0) right.push(structuredClone(p));
                else if (boundary >= written.length) left.push(structuredClone(p));
                else {
                    const units = String(p.reading || '').match(
                        /[ゃゅょぁぃぅぇぉャュョァィゥェォ]/u,
                    )
                        ? String(p.reading).match(/.[ゃゅょぁぃぅぇぉャュョァィゥェォ]?/gu) || []
                        : Array.from(p.reading || '');
                    const r = Math.max(
                        0,
                        Math.min(
                            units.length,
                            Math.round((units.length * boundary) / written.length),
                        ),
                    );
                    left.push({
                        ...p,
                        text: written.slice(0, boundary).join(''),
                        reading: units.slice(0, r).join(''),
                    });
                    right.push({
                        ...p,
                        text: written.slice(boundary).join(''),
                        reading: units.slice(r).join(''),
                    });
                    if (p.reading) candidates.push(structuredClone(part));
                }
                within += written.length;
            }
            ruby[0].push(...left);
            ruby[1].push(...right);
        }
        offset += chars.length;
    }
    halves.forEach((h, i) => {
        if (ruby[i].map((p) => p.text).join('') === h.text) h.ruby = ruby[i];
        if (candidates.length)
            h.readingCandidates = [...(c.readingCandidates || []), ...candidates];
    });
    for (const h of halves) {
        delete h.words;
        delete h.rubySource;
        delete h.displayAt;
        h.readingManual = true;
        h.timing_source = 'manual';
        h.matched = true;
    }
    return halves;
}
export function pasteItems(clipboard, time) {
    if (!clipboard.length || !Number.isFinite(time) || time < 0) return [];
    const first = Math.min(...clipboard.map((x) => x.value.start));
    return clipboard.map((x) => ({
        kind: x.kind,
        value:
            x.kind === 'cue'
                ? retimeCue(x.value, time + x.value.start - first, time + x.value.end - first)
                : {
                      ...structuredClone(x.value),
                      start: time + x.value.start - first,
                      end: time + x.value.end - first,
                  },
    }));
}
export function intersects(a, b) {
    return (
        a.x <= b.x + b.width &&
        a.x + a.width >= b.x &&
        a.y <= b.y + b.height &&
        a.y + a.height >= b.y
    );
}

export function moveTimelineItems(snapshot, items, delta) {
    const result = structuredClone(snapshot),
        valid = items.filter((x) => result[x.kind === 'cue' ? 'cues' : 'notes'][x.index]);
    if (!valid.length || !Number.isFinite(delta)) return result;
    const shift = Math.max(
        delta,
        -Math.min(...valid.map((x) => result[x.kind === 'cue' ? 'cues' : 'notes'][x.index].start)),
    );
    for (const x of valid) {
        const list = result[x.kind === 'cue' ? 'cues' : 'notes'],
            old = list[x.index];
        list[x.index] =
            x.kind === 'cue'
                ? retimeCue(old, old.start + shift, old.end + shift)
                : { ...old, start: old.start + shift, end: old.end + shift };
    }
    return result;
}
