// SPDX-License-Identifier: GPL-3.0-only
export const clamp01 = (n) => Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));
export const hasTimes = (x) =>
    Number.isFinite(x.start) && Number.isFinite(x.end) && x.start >= 0 && x.end > x.start;
export const progressAt = (item, time) =>
    hasTimes(item) ? clamp01((time - item.start) / (item.end - item.start)) : 0;
export const visibleCue = (c) =>
    (c.matched !== false || (c.timing_preserved && c.displayMatched !== false)) && hasTimes(c);
export function shiftTiming(item, scale, offset) {
    return {
        ...item,
        ...(Number.isFinite(item.displayAt) ? { displayAt: item.displayAt * scale + offset } : {}),
        start: Number.isFinite(item.start) ? item.start * scale + offset : null,
        end: Number.isFinite(item.end) ? item.end * scale + offset : null,
        ...(item.words ? { words: item.words.map((w) => shiftTiming(w, scale, offset)) } : {}),
        ...(item.mora ? { mora: item.mora.map((w) => shiftTiming(w, scale, offset)) } : {}),
        ...(item.phonemes
            ? { phonemes: item.phonemes.map((w) => shiftTiming(w, scale, offset)) }
            : {}),
    };
}
export function validateAlignedCues(cues) {
    for (const c of cues) {
        if (c.matched === false) continue;
        if (!hasTimes(c)) throw Error('字幕の開始・終了時刻を確認してください');
        let previous = c.start;
        for (const w of c.words || []) {
            if (w.matched === false) continue;
            if (w.end === undefined) continue;
            if (
                !hasTimes(w) ||
                w.start < c.start - 0.001 ||
                w.end > c.end + 0.001 ||
                w.start < previous - 0.02
            )
                throw Error('単語の時刻は行の範囲内で、前の単語と重ならないようにしてください');
            previous = w.end;
        }
    }
    return cues;
}
export function wordsRuby(cue) {
    return (cue.words || []).flatMap(
        (w) =>
            w.ruby || [
                {
                    text: w.surface ?? w.text ?? '',
                    reading: /[一-龯々]/.test(w.surface ?? w.text ?? '') ? w.reading || '' : '',
                },
            ],
    );
}
