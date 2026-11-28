// SPDX-License-Identifier: GPL-3.0-only
import { t } from './i18n.js';
import { esc } from './model.js';
export function scoringReportHTML(result) {
    if (result?.combined && result.microphoneReports?.length)
        return `<details class="precision-report"><summary>${t('precision.report')}</summary>${result.microphoneReports.map((r) => `<h4>MIC ${esc(r.mic)}</h4>${scoringReportHTML(r.result)}`).join('')}</details>`;
    if (!result?.diagnostics || !result.judgements) return '';
    const d = result.diagnostics,
        time = (s) => Number(s).toFixed(2) + 's';
    return `<details class="precision-report"><summary>${t('precision.report')}</summary>
        <p>${t('precision.centError')}: ${Number(d.meanCentError || 0).toFixed(1)} cents · ${t('precision.excluded')}: ${d.excludedReferenceNotes || 0}</p>
        <p>${['perfect', 'great', 'good', 'ok', 'miss'].map((key) => `${esc(key)} ${Number(result.judgements[key] || 0)}`).join(' · ')}</p>
        ${Number.isFinite(d.medianOnsetDelayMs) ? `<p>${t('precision.delay')}: ${d.medianOnsetDelayMs.toFixed(0)} ms</p>` : ''}
        <div class="precision-phrase-list">${(result.phrases || []).map((p) => `<p>${t('precision.phrase')} ${time(p.start)}–${time(p.end)} · ${p.matched ? Number(p.meanCentError).toFixed(1) + ' cents · ' + t('precision.coverage') + ' ' + Math.round(p.coverage * 100) + '%' : t('precision.unmatched')}</p>`).join('')}</div>
        <small>${t('precision.scope')}</small></details>`;
}
