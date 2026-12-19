import { t as uiText } from './i18n.js';
import { scoringReportHTML, bonusHTML } from './scoring-report.js';
// SPDX-License-Identifier: GPL-3.0-only
import { esc } from './model.js';
import { noteName } from './engine.js';
import { markSVG } from './technique-marks.js';
export function resultAxes(r) {
    const list = [
        [uiText('results.02a833cb1d01'), r.accuracy],
        [uiText('results.573e910c4112'), r.stability],
        [uiText('results.0d9a7df0312c'), r.expression ?? r.dynamic],
        [uiText('results.84ef66040449'), r.rhythm ?? null],
    ];
    const technique = r.vibratoLongTone ?? r.longTone ?? r.technique;
    list.push([uiText('results.18e4ed78169b'), Number.isFinite(technique) ? technique : null]);
    return list;
}
const point = (i, r, n) => [
    Math.sin((i * Math.PI * 2) / n) * r,
    -Math.cos((i * Math.PI * 2) / n) * r,
];
export function rangePiano(range, songRange = null) {
    const vocal = Array.isArray(range) && range.length === 2 && range.every(Number.isFinite),
        song =
            Array.isArray(songRange) && songRange.length === 2 && songRange.every(Number.isFinite);
    if (!vocal && !song) return '';
    range = vocal ? range : [Infinity, -Infinity];
    const low = Math.floor(range[0]),
        high = Math.ceil(range[1]),
        extentLow = Math.min(low, song ? songRange[0] : Infinity),
        extentHigh = Math.max(high, song ? songRange[1] : -Infinity),
        from = Math.max(0, Math.min(36, 12 * Math.floor(extentLow / 12))),
        to = Math.min(127, Math.max(95, 12 * Math.ceil((extentHigh + 1) / 12) - 1)),
        white = [],
        black = [];
    let x = 0;
    for (let midi = from; midi <= to; midi++) {
        const sharp = [1, 3, 6, 8, 10].includes(midi % 12),
            active = midi >= low && midi <= high,
            inSong = Boolean(songRange && midi >= songRange[0] && midi <= songRange[1]);
        if (sharp) black.push({ midi, x: x * 14 - 4, active, inSong });
        else white.push({ midi, x: x++ * 14, active, inSong });
    }
    const keys = (items, sharp) =>
        items
            .map(
                (k) =>
                    '<rect data-midi="' +
                    k.midi +
                    '" x="' +
                    k.x +
                    '" y="0" width="' +
                    (sharp ? 8 : 13) +
                    '" height="' +
                    (sharp ? 35 : 56) +
                    '" rx="1" class="piano-key ' +
                    (sharp ? 'black' : 'white') +
                    (k.active ? ' in-range' : '') +
                    (k.inSong ? ' song-range' : '') +
                    '"><title>' +
                    noteName(k.midi) +
                    (k.active ? uiText('results.719654208cb7') : '') +
                    '</title></rect>',
            )
            .join('');
    return (
        '<svg class="range-piano" viewBox="0 0 ' +
        x * 14 +
        ' 62" role="img" aria-label="' +
        (vocal
            ? uiText('results.e59923c7bad3') +
              noteName(range[0]) +
              uiText('results.9985533827ce') +
              noteName(range[1])
            : uiText('results.5899671a1105') +
              noteName(songRange[0]) +
              uiText('results.9985533827ce') +
              noteName(songRange[1])) +
        uiText('results.be99cc017daf') +
        keys(white, false) +
        keys(black, true) +
        '</svg>'
    );
}
export function resultHTML(r, notes = [], key = 0) {
    const sourcePitches = notes.map((n) => n.midi + key).filter(Number.isFinite),
        reference =
            r.songRange ||
            (sourcePitches.length
                ? [Math.min(...sourcePitches), Math.max(...sourcePitches)]
                : null);
    if (!r.valid)
        return (
            '<p class="empty">' +
            esc(r.reason === 'reference-confidence' ? uiText('precision.noReference') : r.message) +
            '</p>' +
            (reference
                ? uiText('results.1cb066464d0d') +
                  noteName(reference[0]) +
                  ' ～ ' +
                  noteName(reference[1]) +
                  '</p>' +
                  rangePiano(null, reference)
                : '')
        );
    const pitches = notes.map((n) => n.midi + key).filter(Number.isFinite),
        songRange = reference;
    return (
        '<div class="score-radar"><div class="score-total"><span class="section-label">TOTAL SCORE</span><div><strong data-score="' +
        r.score.toFixed(2) +
        uiText('results.656c28c4136f') +
        Math.round(r.coverage * 100) +
        '%</p>' +
        bonusHTML(r) +
        '</div>' + radarHTML(r) +
        '</div><div class="result-advice"><p>' +
        esc(r.comment) +
        uiText('results.e570431efc10') +
        noteName(r.range[0]) +
        ' ～ ' +
        noteName(r.range[1]) +
        '</b></span><span>' +
        markSVG('scoop') +
        uiText('results.c3a001714509') +
        (r.scoops || 0) +
        uiText('results.73f5c7c8c67e') +
        markSVG('turn') +
        uiText('results.e1fd45390880') +
        (r.turns || 0) +
        uiText('results.73f5c7c8c67e') +
        markSVG('vibrato') +
        uiText('results.a8436aad8066') +
        (r.vibratos || []).length +
        uiText('results.73f5c7c8c67e') +
        markSVG('fall') +
        uiText('results.1b1ceb81d320') +
        (r.falls || 0) +
        uiText('results.51a353e956e9') +
        (songRange
            ? uiText('results.80a7ac9be54a') +
              noteName(songRange[0]) +
              ' ～ ' +
              noteName(songRange[1]) +
              '</span></p>'
            : '') +
        rangePiano(r.range, songRange) +
        '<p class="vibrato-details">' +
        (r.vibratos || []).map((v) => esc(v.type) + ' ' + v.hz.toFixed(1) + 'Hz').join(' / ') +
        '</p></div>' +
        scoringReportHTML(r)
    );
}
export function animateResults(root) {
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches,
        start = performance.now();
    const fields = [...root.querySelectorAll('[data-score]')];
    root.querySelectorAll('.radar-value').forEach((el) => el.classList.add('radar-animate'));
    function frame(now) {
        const p = reduce ? 1 : Math.min(1, (now - start) / 1600),
            e = 1 - (1 - p) ** 3;
        for (const el of fields) el.textContent = (Number(el.dataset.score) * e).toFixed(2);
        if (p < 1 && root.isConnected) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
}

export function radarHTML(r) {
    const axes = resultAxes(r),
        n = axes.length,
        points = axes
            .map(([, v], i) => point(i, Math.max(0, Math.min(100, v ?? 0)) * 0.86, n).join(','))
            .join(' '),
        levels = [0.25, 0.5, 0.75, 1]
            .map(
                (k) =>
                    '<polygon points="' +
                    axes.map((_, i) => point(i, 86 * k, n).join(',')).join(' ') +
                    '"/>',
            )
            .join('');
    return (
        '<svg class="radar" viewBox="0 0 370 290" role="img" aria-label="' +
        esc(
            axes
                .map(
                    ([a, v]) =>
                        a + ' ' + (v == null ? uiText('results.39dbce7c3116') : Math.round(v)),
                )
                .join('、'),
        ) +
        '"><g transform="translate(185 137)"><g class="radar-grid">' +
        levels +
        axes
            .map(
                (_, i) =>
                    '<line x1="0" y1="0" x2="' +
                    point(i, 86, n)[0] +
                    '" y2="' +
                    point(i, 86, n)[1] +
                    '"/>',
            )
            .join('') +
        '</g>' +
        (axes.every(([, value]) => Number.isFinite(value))
            ? `<polygon class="radar-value" points="${points}"/>`
            : axes
                  .map(([, value], i) => {
                      if (!Number.isFinite(value)) return '';
                      const [x, y] = point(i, Math.max(0, Math.min(100, value)) * 0.86, n);
                      return `<line x1="0" y1="0" x2="${x}" y2="${y}" stroke="#66d9cc" stroke-width="5"/><circle cx="${x}" cy="${y}" r="4" fill="#66d9cc"/>`;
                  })
                  .join('')) +
        '</g>' +
        axes
            .map(([a, v], i) => {
                const p = point(i, 120, n);
                const x = i === 4 ? 92 : 185 + p[0];
                const y = 137 + p[1] - (i === 4 ? 8 : 0);
                const anchor = i === 4 ? 'end' : 'middle';
                const label = i === 4 ? uiText('results.c502b232586c') : a;
                const second = i === 4
                    ? `<tspan class="axis-wrap" x="${x}" dy="17">${esc(uiText('results.fd6a141332b4'))}</tspan>`
                    : '';
                const value = Number.isFinite(v) ? Math.round(v) : uiText('results.39dbce7c3116');
                return `<text x="${x}" y="${y}" text-anchor="${anchor}">${esc(label)}${second}<tspan x="${x}" dy="18">${esc(value)}</tspan></text>`;
            })
            .join('') +
        '</svg>'
    );
}
