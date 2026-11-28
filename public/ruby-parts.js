// SPDX-License-Identifier: GPL-3.0-only
const kanji = /[\p{Script=Han}々〆]/u;
const hira = (s) =>
    s.normalize('NFKC').replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96));
// Match the written kana to anchors in the reading; only Han runs receive ruby.
export function kanjiRuby(text, reading = '') {
    text = String(text);
    reading = String(reading || '');
    if (!kanji.test(text) || !reading) return [{ text, reading: '' }];
    const parts = text.match(/[\p{Script=Han}々〆]+|[^\p{Script=Han}々〆]+/gu),
        r = hira(reading);
    let calls = 0;
    function match(i, at) {
        if (++calls > 2000) return null;
        if (i === parts.length) return at === r.length ? [] : null;
        const p = parts[i];
        if (!kanji.test(p)) {
            const k = hira(p);
            if (!r.startsWith(k, at)) return null;
            const rest = match(i + 1, at + k.length);
            return rest && [{ text: p, reading: '' }, ...rest];
        }
        for (let end = at + 1; end <= r.length; end++) {
            const rest = match(i + 1, end);
            if (rest) return [{ text: p, reading: r.slice(at, end) }, ...rest];
        }
        return null;
    }
    return match(0, 0) || parts.map((p) => ({ text: p, reading: '' }));
}
