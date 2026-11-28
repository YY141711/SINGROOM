import { t as uiText } from './i18n.js';
// SPDX-License-Identifier: GPL-3.0-only
import { esc } from './model.js';
import { kanjiRuby } from './ruby-parts.js';
import { captionWithRuby } from './caption-edit.js';
const han = (text) => /[\p{Script=Han}々〆]/u.test(text);
const segments = (token) =>
    token.ruby?.map((p) => p.text).join('') === token.text
        ? token.ruby
        : token.reading
          ? kanjiRuby(token.text, token.reading)
          : (String(token.text).match(/[\p{Script=Han}々〆]+|[^\p{Script=Han}々〆]+/gu) || []).map(
                (text) => ({ text, reading: '' }),
            );
function source(cue) {
    const c = captionWithRuby(cue),
        words = cue.words || [];
    if (words.length && words.map((w) => w.surface ?? w.text ?? '').join('') === c.text)
        return {
            kind: 'word',
            items: words.map((w) => ({
                text: w.surface ?? w.text,
                reading: w.reading || '',
                ruby: w.ruby,
            })),
        };
    return {
        kind: 'ruby',
        items:
            c.ruby?.map((p) => p.text).join('') === c.text
                ? c.ruby
                : [{ text: c.text, reading: '' }],
    };
}
export function readingEditorHTML(cue, cueIndex) {
    if (cue.kind === 'line-reset') return uiText('caption-reading-editor.62845c654931');
    if (cue.kind === 'interlude') return uiText('caption-reading-editor.6ddc515ce3d9');
    const s = source(cue);
    return (
        (cue.spaceBefore ? '&nbsp;' : '') +
        s.items
            .map((token, i) =>
                segments(token)
                    .map((p, j) =>
                        han(p.text)
                            ? '<ruby>' +
                              esc(p.text) +
                              '<rt contenteditable="true" role="textbox" tabindex="0" aria-label="' +
                              esc(p.text) +
                              uiText('caption-reading-editor.7aa6b90fcdd8') +
                              cueIndex +
                              '" data-reading-source="' +
                              s.kind +
                              '" data-reading-index="' +
                              i +
                              '" data-reading-piece="' +
                              j +
                              '" data-reading-value="' +
                              esc(p.reading || '') +
                              '" data-empty="' +
                              !p.reading +
                              '">' +
                              esc(p.reading || uiText('caption-reading-editor.50c14419a7c0')) +
                              '</rt></ruby>'
                            : esc(p.text),
                    )
                    .join(''),
            )
            .join('') +
        (cue.spaceAfter ? '&nbsp;' : '')
    );
}
export function editCaptionReading(cue, kind, index, piece, value) {
    const s = source(cue);
    if (kind !== s.kind || !Number.isInteger(index) || !s.items[index])
        throw Error(uiText('caption-reading-editor.eaf28c5099c1'));
    const parts = segments(s.items[index]);
    if (!Number.isInteger(piece) || !parts[piece] || !han(parts[piece].text))
        throw Error(uiText('caption-reading-editor.860cc6c16446'));
    value = String(value).replace(/\s/g, '');
    if (value.length > 500) throw Error(uiText('caption-reading-editor.da4847a0e63d'));
    parts[piece].reading = value;
    const reading = parts.map((p) => (han(p.text) ? p.reading || '' : p.text)).join(''),
        result = structuredClone(captionWithRuby(cue));
    delete result.rubySource;
    result.readingManual = true;
    if (kind === 'word') {
        const word = result.words[index];
        word.ruby = structuredClone(parts);
        word.reading = reading;
        word.reading_source = 'manual';
        word.alignment_text = word.phonetic_text = reading;
        word.mora = [];
        word.phonemes = [];
        result.ruby = result.words.flatMap(
            (w) => w.ruby || [{ text: w.surface ?? w.text, reading: w.reading || '' }],
        );
    } else {
        delete result.words;
        result.ruby = s.items.flatMap((token, i) =>
            i === index
                ? parts.map((p) => ({ ...p, reading_source: 'manual' }))
                : structuredClone(segments(token)),
        );
    }
    return result;
}
