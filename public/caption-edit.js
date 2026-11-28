// SPDX-License-Identifier: GPL-3.0-only
export function captionWithRuby(cue) {
    const words = cue.words || [];
    if (cue.ruby?.map((p) => p.text).join('') === cue.text) return cue;
    if (words.map((w) => w.surface ?? w.text ?? '').join('') === cue.text)
        return {
            ...cue,
            ruby: words.map((w) => ({ text: w.surface ?? w.text, reading: w.reading })),
        };
    if (cue.rubySource && cue.ruby) return { ...cue, text: cue.ruby.map((p) => p.text).join('') };
    return cue;
}
export function captionReading(cue) {
    if (cue.chorus || cue.section === 'chorus' || cue.kind === 'interlude') return '';
    if (cue.ruby?.map((p) => p.text).join('') === cue.text)
        return cue.ruby.map((p) => p.reading || p.text).join('');
    if (cue.words?.map((w) => w.surface ?? w.text ?? '').join('') === cue.text)
        return cue.words.map((w) => w.reading || w.surface || w.text || '').join('');
    return '';
}
export function captionCharacters(text) {
    return typeof Intl.Segmenter === 'function'
        ? [...new Intl.Segmenter('ja', { granularity: 'grapheme' }).segment(text)].map(
              (x) => x.segment,
          )
        : Array.from(text);
}
