// SPDX-License-Identifier: GPL-3.0-only
import { t } from './i18n.js';
import { esc } from './model.js';
export function bonusHTML(result) {
    const bonus = result?.aiBonus;
    if (!Number.isFinite(bonus?.base) || !Number.isFinite(bonus.applied)) return '';
    const preview = Number.isFinite(bonus.listening?.applied)
        ? ` (${t('ai.listening')} +${bonus.listening.applied.toFixed(2)})`
        : '';
    return `<p class="ai-breakdown">${t('ai.base')} ${bonus.base.toFixed(2)} · ${t('ai.bonus')} +${bonus.applied.toFixed(2)}${preview}</p>`;
}

function phraseRow(p, time) {
    const match = Number.isFinite(p.pitchMatch) ? Math.round(p.pitchMatch * 100) : null;
    const label = t('precision.match');
    const meter =
        match === null
            ? ''
            : `<label class="phrase-match">${label}<meter min="0" max="100" value="${match}"></meter>${match}%</label>`;
    const detail = p.matched
        ? Number(p.meanCentError).toFixed(1) +
          ' cents · ' +
          t('precision.coverage') +
          ' ' +
          Math.round(p.coverage * 100) +
          '%'
        : t('precision.unmatched');
    const tip = ['input', 'high', 'low', 'steady', 'intervals'].includes(p.guidance)
        ? ' · ' + esc(t('precision.tip.' + p.guidance))
        : '';
    return `<p>${t('precision.phrase')} ${time(p.start)}–${time(p.end)} · ${detail}${tip}${meter}</p>`;
}

export function scoringReportHTML(result) {
    if (result?.combined && result.microphoneReports?.length)
        return `<details class="precision-report"><summary>${t('precision.report')}</summary>${result.microphoneReports.map((r) => `<h4>MIC ${esc(r.mic)}</h4>${bonusHTML(r.result)}${scoringReportHTML(r.result)}`).join('')}</details>`;
    if (!result?.diagnostics || !result.judgements) return '';
    const d = result.diagnostics,
        time = (s) => Number(s).toFixed(2) + 's';
    return `<details class="precision-report"><summary>${t('precision.report')}</summary>
        ${(result.aiBonus?.evidence || [])
            .map((item) => `<p>${time(item.start)}–${time(item.end)} · ${t('ai.release')}</p>`)
            .join('')}
        ${d.alignmentOffsetMs && Number.isFinite(d.alignmentOffsetMs) ? `<p>${t('precision.aiOffset')} ${d.alignmentOffsetMs > 0 ? '+' : ''}${d.alignmentOffsetMs} ms</p>` : ''}
        <p>${t('precision.centError')}: ${Number(d.meanCentError || 0).toFixed(1)} cents · ${t('precision.excluded')}: ${d.excludedReferenceNotes || 0}</p>
        <p>${['perfect', 'great', 'good', 'ok', 'miss'].map((key) => `${esc(key)} ${Number(result.judgements[key] || 0)}`).join(' · ')}</p>
        ${Number.isFinite(d.medianOnsetDelayMs) ? `<p>${t('precision.delay')}: ${d.medianOnsetDelayMs.toFixed(0)} ms</p>` : ''}
        <div class="precision-phrase-list">${(result.phrases || []).map((p) => phraseRow(p, time)).join('')}</div>
        <small>${t('precision.scope')}</small></details>`;
}
