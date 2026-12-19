import { t as uiText } from './i18n.js';
import { alignmentReadingHints, keepManualReadings, preserveUncertainAlignment } from './alignment-preserve.js';
// SPDX-License-Identifier: GPL-3.0-only
import { $, api, toast } from './shared.js';
import { esc } from './model.js';
import { hasTimes, shiftTiming, wordsRuby } from './alignment-model.js';
let context,
    session = 0,
    active = null,
    revision = 0;
const audioUploads = new WeakMap();
export function resetAlignmentUI(ctx) {
    if (active) requestCancellation(active);
    context = ctx;
    session++;
    revision = 0;
    $('alignmentStatus').textContent = uiText('alignment-ui.4b213444bb47');
    $('alignmentProgress').value = 0;
    $('alignmentStepProgress').value = 0;
    $('alignmentTotalText').textContent = '0%';
    $('alignmentStepText').textContent = uiText('alignment-ui.2e4824ce9a4e');
    $('alignVocalStatus').textContent = ctx.vocals()
        ? uiText('alignment-ui.daee1fb63ee1')
        : uiText('alignment-ui.94dfb3bffd7a');
    $('alignmentAudio').value = '';
    $('alignUseAnchors').checked =
        ctx.cues().length > 0 &&
        ctx.cues().every((c) => hasTimes(c) && c.timing_source !== 'placeholder');
    $('alignmentCancel').hidden = true;
    $('alignmentExport').disabled = !ctx.cues().length;
}
export function alignmentChanged() {
    revision++;
}
export function wordEditor(c, i) {
    if (!c.words?.length) return '';
    return (
        uiText('alignment-ui.15bb8fe53a1a') +
        c.words.length +
        ')</summary>' +
        c.words
            .map(
                (w, j) =>
                    '<div class="word-row"><b>' +
                    esc(w.surface ?? w.text) +
                    uiText('alignment-ui.201d90d7c8e0') +
                    (i + 1) +
                    uiText('alignment-ui.753d72b88b17') +
                    (j + 1) +
                    uiText('alignment-ui.92e641f150bf') +
                    j +
                    '" data-cue="' +
                    i +
                    '" data-part="reading" value="' +
                    esc(w.reading || '') +
                    uiText('alignment-ui.695d9453cd71') +
                    j +
                    '" data-cue="' +
                    i +
                    '" data-part="start" value="' +
                    (w.start ?? '') +
                    uiText('alignment-ui.3bceedc7c036') +
                    j +
                    '" data-cue="' +
                    i +
                    '" data-part="end" value="' +
                    (w.end ?? '') +
                    uiText('alignment-ui.4aea168bd368') +
                    esc(w.dictionary_reading || '—') +
                    '<br>' +
                    esc(w.reading_source || '') +
                    '<br>' +
                    confidence(w) +
                    '</small></div>',
            )
            .join('') +
        '</details>'
    );
}
export function confidence(c) {
    return (
        (c.matched === false
            ? uiText('alignment-ui.e418863d8d34')
            : c.status === 'partial'
              ? uiText('alignment-ui.0348b7c04599')
              : '') +
        (typeof c.confidence === 'number'
            ? 'confidence ' + c.confidence.toFixed(2)
            : uiText('alignment-ui.3d703406bd88'))
    );
}
function payload(operation) {
    const ctx = context;
    return {
        operation,
        synthetic: $('alignSynthetic').checked,
        lines: ctx.cues().map((c) => shiftTiming(alignmentReadingHints(c), ctx.scale(), ctx.offset())),
        method: $('alignMethod').value,
        model: $('alignModel').value,
        device: $('alignDevice').value,
        threshold: Number($('alignThreshold').value),
        use_anchors: $('alignUseAnchors').checked,
        duty_percent: Number($('alignDuty').value),
        memory_percent: Number($('alignMemory').value),
        force: $('alignForce').checked,
    };
}
export async function runAlignment(operation) {
    if (active) return toast(uiText('alignment-ui.14598ce5f4fa'));
    const current = session,
        version = revision,
        ctx = context;
    if (!ctx.cues().length) return toast(uiText('alignment-ui.7503415744f6'));
    const run = { operation, id: null, stopping: false };
    active = run;
    $('alignmentStatus').textContent = uiText('alignDesk.preparing');
    $('alignmentProgress').removeAttribute('value');
    $('alignmentStepProgress').removeAttribute('value');
    $('alignmentTotalText').textContent = '—';
    $('alignmentStepText').textContent = '—';
    $('alignmentCancel').hidden = false;
    $('alignmentCancel').disabled = false;
    $('autoAlign').disabled = true;
    $('generateRuby').disabled = true;
    try {
        const data = payload(operation);
        if (operation === 'align') {
            if ($('alignAudioChoice').value === 'vocals') {
                const url = ctx.vocals();
                if (!url) throw Error(uiText('alignment-ui.53c51e6826d2'));
                data.source = { type: 'file', url };
                data.audio_variant = 'generated_vocals';
            } else data.source = await ctx.source();
        }
        if (obsolete(run, current)) return;
        const job = await api('/api/alignment', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data),
        });
        run.id = job.id;
        if (obsolete(run, current)) {
            await cancelJob(run);
            return;
        }
        while (true) {
            const state = await api('/api/alignment/' + job.id);
            if (obsolete(run, current)) return;
            $('alignmentProgress').value = state.percent;
            $('alignmentTotalText').textContent = Math.round(state.percent || 0) + '%';
            $('alignmentStepProgress').removeAttribute('value');
            if (state.state === 'done' || Number.isFinite(state.step_percent))
                $('alignmentStepProgress').value =
                    state.state === 'done' ? 100 : state.step_percent;
            $('alignmentStepText').textContent =
                (state.step || state.message || state.state) +
                (Number.isFinite(state.step_percent)
                    ? ' ' + Math.round(state.step_percent) + '%'
                    : uiText('alignment-ui.4548d1312faf'));
            $('alignmentStatus').textContent = state.message || state.error || state.state;
            if (state.state === 'error') throw Error(state.error);
            if (state.state === 'cancelled') throw Error(uiText('alignment-ui.0fe61be0ee00'));
            if (state.state === 'done') {
                if (session !== current || revision !== version)
                    throw Error(uiText('alignment-ui.c70eb5dcdcef'));
                const result = state.result;
                if (result.vocals_url) {
                    $('vocalPreview').src = result.vocals_url;
                    $('vocalPreview').hidden = false;
                }
                if (operation === 'tokenize') {
                    const previous = ctx.cues();
                    result.lines = result.lines.map((c, i) => {
                        const old = previous[i];
                        const same =
                            old.words?.length === c.words.length &&
                            old.words.every((w, j) => (w.surface ?? w.text) === c.words[j].surface);
                        return keepManualReadings({
                            ...old,
                            text: c.text,
                            ruby: c.ruby,
                            words: c.words.map((w, j) => ({
                                ...w,
                                ...(same
                                    ? {
                                          start: old.words[j].start,
                                          end: old.words[j].end,
                                          matched: old.words[j].matched,
                                          confidence: old.words[j].confidence,
                                      }
                                    : {}),
                            })),
                        }, old);
                    });
                }
                if (operation === 'align')
                    result.lines = preserveUncertainAlignment(ctx.cues(), result.lines);
                ctx.apply(result, operation === 'align');
                const unmatched = result.lines.filter(
                    c => c.kind !== 'interlude' && (c.matched === false || c.status === 'partial'),
                ).length;
                $('alignmentStatus').textContent =
                    operation === 'tokenize'
                        ? uiText('alignment-ui.cf9731a21148')
                        : (result.metadata.cache_hit
                              ? uiText('alignment-ui.79d350d87dfc')
                              : uiText('alignment-ui.81daf701df24')) +
                          unmatched +
                          uiText('alignment-ui.a9ba01666330');
                toast(uiText('alignment-ui.1164c2c1a1b2'));
                break;
            }
            await new Promise((r) => setTimeout(r, 900));
        }
    } catch (e) {
        if (!obsolete(run, current)) {
            $('alignmentStatus').textContent = e.message;
            toast(e.message);
        }
    } finally {
        if (run.cancellation) await run.cancellation;
        if (run.stopping && current === session && !run.cancelFailed) {
            $('alignmentStatus').textContent = uiText('alignment-ui.0fe61be0ee00');
        } else if (run.cancelFailed && current === session) {
            $('alignmentStatus').textContent = uiText('alignDesk.stopFailed');
        }
        active = null;
        $('alignmentCancel').hidden = true;
        $('autoAlign').disabled = false;
        $('generateRuby').disabled = false;
    }
}
$('autoAlign').onclick = () => runAlignment('align');
$('generateRuby').onclick = () => runAlignment('tokenize');
function obsolete(run, current) {
    return run.stopping || session !== current;
}
async function cancelJob(run) {
    if (!run.id) return;
    const id = run.id;
    run.id = null;
    try {
        await api('/api/alignment/' + id + '/cancel', { method: 'POST' });
    } catch (error) {
        run.cancelFailed = true;
        toast(error.message, false);
    }
}
function requestCancellation(run) {
    if (run.stopping) return run.cancellation;
    run.stopping = true;
    $('alignmentCancel').disabled = true;
    $('alignmentStatus').textContent = uiText('alignDesk.stopping');
    run.cancellation = cancelJob(run);
    return run.cancellation;
}
$('alignmentCancel').onclick = () => active && requestCancellation(active);
$('timelineSyncDialog').addEventListener('close', () => {
    if (!$('timelineSyncDialog').open && active?.operation === 'align')
        requestCancellation(active);
});
$('alignmentExport').onclick = () => $('okmExport').click();
$('songForm').addEventListener('input', alignmentChanged);
