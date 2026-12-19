// SPDX-License-Identifier: GPL-3.0-only

export function keyboardCells(kana = true) {
    const rows = kana
        ? [
              'あかさたなはまやら',
              'いきしちにひみ　り',
              'うくすつぬふむゆる',
              'えけせてねへめ　れ',
              'おこそとのほもよろ',
              'ぁぃぅぇぉっゃゅょ',
          ]
        : ['123456789', 'QWERTYUIO', 'ASDFGHJKL', 'ZXCVBNM　　', '-_. ,/:;!', '　　　　?　　'];
    const cells = rows.flatMap((row, y) =>
        [...row].map((char, x) => ({ label: char.trim(), char, row: y + 1, col: x + 1 })),
    );
    if (kana)
        for (const [i, char] of [...'わをん゛゜ー'].entries())
            cells.push({
                label: char,
                char: i < 3 || i === 5 ? char : undefined,
                action: i === 3 ? 'voiced' : i === 4 ? 'semi' : undefined,
                row: i + 1,
                col: 10,
            });
    else
        cells.push(
            { label: '0', char: '0', row: 1, col: 10 },
            { label: 'P', char: 'P', row: 2, col: 10 },
        );
    cells.push(
        { label: kana ? '英数' : 'かな', action: 'mode', row: 3, col: 11, span: 2, height: 2 },
        { label: '一字消す', action: 'back', row: 1, col: 11, span: 2 },
        { label: '消去', action: 'clear', row: 2, col: 11, span: 2 },
        { label: '検索', action: 'search', row: 5, col: 11, span: 2, height: 2 },
    );
    return cells;
}
export function modifyKana(value, kind) {
    if (!value) return value;
    const groups = [
            'かが',
            'きぎ',
            'くぐ',
            'けげ',
            'こご',
            'さざ',
            'しじ',
            'すず',
            'せぜ',
            'そぞ',
            'ただ',
            'ちぢ',
            'つづ',
            'てで',
            'とど',
            'はばぱ',
            'ひびぴ',
            'ふぶぷ',
            'へべぺ',
            'ほぼぽ',
            'うゔ',
        ],
        last = [...value].at(-1),
        group = groups.find((g) => g.includes(last));
    if (!group) return value;
    const replacement = kind === 'semi' ? group[2] || last : group[1];
    return [...value].slice(0, -1).join('') + replacement;
}
