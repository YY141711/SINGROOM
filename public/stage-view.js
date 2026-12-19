// SPDX-License-Identifier: GPL-3.0-only
import { t } from './i18n.js';
import { esc } from './model.js';
import { noteName } from './engine.js';
import { radarHTML, rangePiano, resultAxes } from './results.js';
import { bonusHTML, scoringReportHTML } from './scoring-report.js';
import { markSVG } from './technique-marks.js';

export function stageHeading(song, mode) {
    return `<div class="show-title"><div><h2>${esc(song.title)}</h2>
        <p>${esc(song.artist)}</p></div><strong>${esc(mode || t('scoring.normal'))}</strong></div>`;
}

export function stageLoading(song, count) {
    return stageHeading(song, t('scoring.ai')) +
        `<div class="ai-wait" role="status">
            <h2>${t('ai.wait')}</h2>
            <progress max="${count}"></progress>
            <div class="ai-count"></div>
            <button type="button">${t('ai.skip')}</button>
        </div>`;
}
const voice = range => range?.length === 2 && range.every(Number.isFinite)
    ? noteName(range[0]) + ' – ' + noteName(range[1]) : '—';
function techniques(r) {
    const items = [
        ['scoop','html.9be5495d0bd2',r.scoops],
        ['turn','html.77eeab86b96b',r.turns],
        ['vibrato','html.6094ea11ac0c',r.vibratos?.length],
        ['fall','html.27e1b68e75c3',r.falls],
    ];
    return '<div class="show-skills">' + items.map(([kind,key,count]) =>
        '<span>' + markSVG(kind) + t(key) + ' <b>' + Number(count || 0) + '</b></span>'
    ).join('') + '</div>';
}
function insufficient(r) {
    const reason = r.reason === 'reference-confidence' ? t('precision.noReference') :
        r.message || t('ai.insufficient');
    return '<div class="show-missing"><strong>—</strong><p>' + esc(reason) + '</p></div>';
}
function commonRange(notes, key) {
    let lo = Infinity, hi = -Infinity;
    for (const n of notes) {
        if (n.chorus || n.kind === 'interlude' || !Number.isFinite(n.midi)) continue;
        lo = Math.min(lo,n.midi + key);
        hi = Math.max(hi,n.midi + key);
    }
    return lo <= hi ? [lo, hi] : null;
}
function scoreCard(entry, reference, compact) {
    const r = entry.result;
    const mic = Number(entry.mic);
    const label = mic ? 'MIC ' + mic : t('player.08b602275aee');
    const caption = '<h3>' + label + '</h3>';
    const opening = '<section class="show-card" data-mic="' + (mic || 0) + '">';
    if (!r.valid || !Number.isFinite(r.score))
        return '<section class="show-card is-missing" data-mic="' + (mic || 0) + '">' +
            caption + insufficient(r) + '</section>';
    const total = '<div class="show-total">' + caption +
        '<strong data-score="' + r.score.toFixed(2) + '">0.00</strong>' +
        '<small>' + t('users-ui.08dddeac1319') + '</small>' + bonusHTML(r) + '</div>';
    const range = r.songRange || reference;
    const keys = '<div class="show-range"><p>' + t('room.range') + '　' + voice(r.range) +
        '　<span>' + t('show.songRange') + '　' + voice(range) + '</span></p>' +
        rangePiano(r.range,range) + '</div>';
    return opening + total + radarHTML(r) +
        (compact ? '' : keys + techniques(r) + '<p class="show-tip">' + esc(r.comment) + '</p>') +
        '</section>';
}
export function stageResults(song, mode, entries, key) {
    const range = commonRange(song.notes || [],key);
    const count = entries.length;
    return stageHeading(song,mode) +
        `<div class="show-grid" data-count="${count}">${entries.map(r =>
            scoreCard(r,range,count>1)).join('')}</div>
        <div class="show-footer"><span>${t('show.detailHint')}</span>
        <button id="resultHoldHint" data-command="pause">${t('player.1485b1f21634')}</button></div>`;
}

// Read only the stored take. Late AI jobs must not replace the score shown on TV.
export function takeResults(entry, source) {
    const normal = entry?.results || [];
    if (source !== 'ai') return normal;
    const ready = new Map((entry?.aiResults || [])
        .filter(item=>item.state==='done' && item.result?.valid && Number.isFinite(item.result.score))
        .map(item=>[item.mic,item]));
    return normal.map(item=>ready.get(item.mic)).filter(Boolean);
}
export function takeDetail(r) {
    if (!r.valid || !Number.isFinite(r.score)) return insufficient(r);
    const metrics = resultAxes(r).map(([label,val]) =>
        '<div><dt>' + esc(label) + '</dt><dd>' +
        (Number.isFinite(val) ? Math.round(val) : '—') + '</dd></div>').join('');
    return '<div class="take-detail"><strong>' + r.score.toFixed(2) + ' ' +
        t('users-ui.08dddeac1319') + '</strong>' + bonusHTML(r) + '<p>' + esc(r.comment) +
        '</p><dl>' + metrics + '</dl><p>' + t('room.range') + '　' + voice(r.range) +
        '</p>' + techniques(r) + scoringReportHTML(r) + '</div>';
}

