// SPDX-License-Identifier: GPL-3.0-only
import { api, reload, channel } from './shared.js';
import { t } from './i18n.js';
import { esc } from './model.js';
import { noteName } from './engine.js';
import { scoringReportHTML, bonusHTML } from './scoring-report.js';

export function aiResultHTML(items = []) {
    if (!Array.isArray(items) || !items.length) return '';
    return `<aside class="ai-results"><h3>${t('ai.result.title')}</h3><p>${t('ai.result.explain')}</p>${items
        .map((item) => {
            const prefix = `<strong>MIC ${esc(item.mic)}</strong> `;
            if (item.state === 'done') {
                const r = item.result;
                if (r?.reason === 'reference-confidence')
                    return `<p>${prefix}${t('precision.noReference')}</p>`;
                if (!r?.valid || !Number.isFinite(r.score))
                    return `<p>${prefix}${t('ai.insufficient')}</p>`;
                const metric = (name, value) =>
                    Number.isFinite(value)
                        ? `<span>${t('ai.metric.' + name)} <b>${value.toFixed(1)}</b></span>`
                        : '';
                return `<section class="ai-result-row" data-ai-mic="${item.mic}">${prefix}<b class="ai-score">${r.score.toFixed(2)}</b>${bonusHTML(r)}<div class="ai-metrics">${metric('pitch', r.accuracy)}${metric('stability', r.stability)}${metric('rhythm', r.rhythm)}${metric('expression', r.expression)}${metric('longTone', r.longTone)}${metric('vibrato', r.technique)}</div><p>${t('ai.techniques', { 0: r.scoops || 0, 1: r.turns || 0, 2: r.vibratos?.length || 0, 3: r.falls || 0 })}</p><p>${t('ai.range')} ${esc(noteName(r.range?.[0]))}〜${esc(noteName(r.range?.[1]))} · ${t('ai.coverage')} ${Math.round((r.coverage || 0) * 100)}%</p><small>PESTO ${esc(item.model?.version || '')} · ${esc(item.device || 'cpu')} · ${Number(item.elapsedSeconds || 0).toFixed(1)}s${Number.isFinite(item.rtf) ? ' · RTF ' + item.rtf.toFixed(2) : ''}</small><p>${esc(r.comment || '')}</p>${scoringReportHTML(r)}</section>`;
            }
            if (item.state === 'error')
                return `<p>${prefix}${t('ai.failed')} <small>${esc(item.error || '')}</small></p>`;
            if (item.state === 'cancelled') return `<p>${prefix}${t('precision.cancelled')}</p>`;
            const state = ['upload', 'queued', 'loading', 'pitch', 'verification'].includes(
                item.stage || item.state,
            )
                ? item.stage || item.state
                : 'loading';
            return `<p>${prefix}${t('ai.stage.' + state)}${item.progress > 0 ? ` ${Math.round(item.progress * 100)}%` : ''}</p><progress max="1"${item.progress > 0 ? ` value="${item.progress}"` : ''}></progress>${item.id ? `<button data-ai-cancel="${esc(item.id)}">${t('precision.cancel')}</button>` : ''}`;
        })
        .join('')}</aside>`;
}

export function beginAiAnalysis({
    historyId,
    singers,
    notes,
    device,
    octaves,
    gate,
    policy,
    autoMicLatency,
    early = false,
    onUpdate,
}) {
    let cancelled = false;
    const cancelJob = id => api('/api/ai-scoring/jobs/' + id + '/cancel', { method: 'POST' });
    const items = singers
        .filter((m) => m.aiRecording)
        .map((m) => ({
            mic: m.index + 1,
            state: 'upload',
            stage: 'upload',
            progress: 0,
            recording: m.aiRecording,
        }));
    const notify = () => onUpdate(items);
    notify();
    const done = Promise.all(
        items.map(async (item) => {
            const recording = item.recording;
            delete item.recording;
            try {
                const segments = structuredClone(recording.segments);
                const wav = await recording.wav();
                if (cancelled) return;
                const { id } = await api('/api/ai-scoring/jobs', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        historyId,
                        mic: item.mic,
                        notes,
                        segments,
                        early,
                        device,
                        octaves,
                        gate,
                        policy,
                        autoMicLatency,
                    }),
                });
                item.id = id;
                if (cancelled) {
                    await cancelJob(id);
                    return;
                }
                await api('/api/ai-scoring/jobs/' + id + '/audio', {
                    method: 'PUT',
                    headers: { 'Content-Type': 'audio/wav' },
                    body: wav,
                });
                item.state = 'queued';
                item.stage = 'queued';
                notify();
                while (!cancelled) {
                    await new Promise((resolve) =>
                        setTimeout(resolve, item.state === 'queued' ? 500 : 200),
                    );
                    const job = await api('/api/ai-scoring/jobs/' + id);
                    Object.assign(item, job);
                    notify();
                    if (['done', 'error', 'cancelled'].includes(job.state)) break;
                }
            } catch (error) {
                item.state = 'error';
                item.error = error.message === 'duration' ? t('ai.duration') : error.message;
                notify();
            }
        }),
    );
    done.then(async () => {
        try {
            await reload();
            channel.postMessage({ type: 'refresh' });
            window.dispatchEvent(new Event('librarychange'));
        } catch {}
    });
    return {
        items,
        done,
        cancel() {
            cancelled = true;
            for (const item of items)
                if (item.id && !['done', 'error', 'cancelled'].includes(item.state))
                    cancelJob(item.id).catch(error => console.warn(error.message));
        },
    };
}
document.addEventListener('click', async (event) => {
    const button = event.target.closest?.('[data-ai-cancel]');
    if (!button) return;
    button.disabled = true;
    try {
        await api('/api/ai-scoring/jobs/' + button.dataset.aiCancel + '/cancel', {
            method: 'POST',
        });
    } catch {
        button.disabled = false;
    }
});
