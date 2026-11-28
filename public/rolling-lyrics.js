// SPDX-License-Identifier: GPL-3.0-only
import { rubyHTML, captionProgress } from './model.js';
import { progressAt, hasTimes } from './alignment-model.js';
import { captionPart, interludeWindow } from './caption-parts.js';
export function lyricSlots(cues, t) {
    const base = 0;
    return [0, 1, 2].map((slot) => {
        let i = base + slot;
        if (i >= cues.length) return null;
        while (
            i + 3 < cues.length &&
            t >=
                Math.max(
                    cues[i].end + 0.35,
                    Number.isFinite(cues[i + 3].displayAt) ? cues[i + 3].displayAt : -Infinity,
                )
        )
            i += 3;
        const cue = cues[i];
        const opacity =
            t < cue.start ? 1 : t <= cue.end ? 1 : Math.max(0, 1 - (t - cue.end) / 0.35);
        return { cue, index: i, opacity };
    });
}
export function displayLines(cues) {
    const lines = [];
    for (const c of cues) {
        const last = lines.at(-1);
        if (
            c.lineBreak === false &&
            last &&
            !['interlude', 'line-reset'].includes(last.kind) &&
            !['interlude', 'line-reset'].includes(c.kind) &&
            last.part === c.part &&
            (last.lane ?? 0) === (c.lane ?? 0)
        ) {
            last.end = Math.max(last.end, c.end);
            last.segments.push(c);
        } else lines.push({ ...c, segments: [c] });
    }
    return lines;
}
export function rollingItems(cues, time) {
    const resets = cues.filter((c) => c.kind === 'line-reset').sort((a, b) => a.start - b.start);
    const from = resets.filter((c) => c.start <= time).at(-1)?.start ?? -Infinity,
        to = resets.find((c) => c.start > time)?.start ?? Infinity;
    // A reset changes the row, not the singing clock of a cue crossing its position.
    const group = cues.filter((c) => c.kind !== 'line-reset' && c.end > from && c.start < to);
    const window = interludeWindow(group, time);
    if (window.interlude) return { interlude: true, slots: [] };
    return {
        interlude: false,
        slots: lyricSlots(
            displayLines(
                group.filter(
                    (c) => c.kind !== 'interlude' && c.start >= window.from && c.start < window.to,
                ),
            ),
            time,
        ),
    };
}
export function renderRolling(root, cues, time, furigana = true) {
    renderRollingItems(root, rollingItems(cues, time), time, furigana);
}
export function renderRollingItems(root, items, time, furigana = true) {
    const window = items;
    if (window.interlude) {
        root.innerHTML =
            '<div class="rolling-line interlude-line"><span class="rolling-word"><span class="rolling-base">♪ 間奏</span></span></div>';
        return;
    }
    const slots = items.slots;
    root.innerHTML = slots
        .map((item) => {
            if (!item) return '<div class="rolling-line"></div>';
            const { cue } = item,
                opacity = time <= cue.end ? 1 : Math.max(0, 1 - (time - cue.end) / 0.35),
                assigned = captionPart(cue.part);
            return (
                '<div class="rolling-line" style="opacity:' +
                opacity +
                '">' +
                (assigned
                    ? '<span class="part-symbol" style="color:' +
                      assigned.color +
                      '">' +
                      assigned.symbol +
                      '</span>'
                    : '') +
                cue.segments
                    .map((segment) => {
                        const words = segment.words?.some((w) => hasTimes(w))
                            ? segment.words
                            : null;
                        return (words || [segment])
                            .map((w, j) => {
                                const part = words
                                    ? {
                                          text: w.surface ?? w.text,
                                          ruby: w.ruby || [
                                              { text: w.surface ?? w.text, reading: w.reading },
                                          ],
                                          spaceBefore: segment.spaceBefore && j === 0,
                                          spaceAfter: segment.spaceAfter && j === words.length - 1,
                                      }
                                    : segment;
                                const html =
                                        segment.kind === 'interlude'
                                            ? '♪ 間奏'
                                            : rubyHTML(
                                                  part,
                                                  furigana &&
                                                      !segment.chorus &&
                                                      segment.section !== 'chorus',
                                              ),
                                    p = words
                                        ? w.matched === false &&
                                          (!w.timing_preserved || w.displayMatched === false)
                                            ? 0
                                            : progressAt(w, time)
                                        : captionProgress(segment, time);
                                return (
                                    '<span class="rolling-word ' +
                                    (segment.chorus ? 'chorus-line' : '') +
                                    '"><span class="rolling-base">' +
                                    html +
                                    '</span><span class="rolling-sung" ' +
                                    (segment.chorus || segment.kind === 'interlude'
                                        ? 'hidden'
                                        : '') +
                                    ' style="' +
                                    (assigned ? 'color:' + assigned.color + ';' : '') +
                                    'clip-path:inset(0 ' +
                                    (1 - p) * 100 +
                                    '% 0 0)">' +
                                    html +
                                    '</span></span>'
                                );
                            })
                            .join('');
                    })
                    .join('') +
                '</div>'
            );
        })
        .join('');
}
