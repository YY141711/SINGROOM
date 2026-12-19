// SPDX-License-Identifier: GPL-3.0-only
import { t } from './i18n.js';
import { $, change } from './shared.js';
import { selectOutput, userMessage } from './user-errors.js';
import { openMicrophone } from './microphone.js';
import { stopMicTest } from './mic-test.js';
import { calibrationSignal } from './leak-calibration.js';
import {
    LEAK_VERSION,
    leakOutputKey,
    leakProfileKey,
    validLeakProfile,
} from './accompaniment-leak.js';

const start = $('leakTestStart'),
    stop = $('leakTestStop'),
    status = $('leakTestStatus');
const results = new Map();
let current;
const target = $('leakMicIndex');
const inputs = ['mic', 'mic1', 'mic2', 'mic3'];
const selected = () => Number(target.value);

function renderResult(result) {
    $('leakLevels').hidden = !result;
    if (!result) return;
    const signed = (value) => `${value < 0 ? '−' : ''}${Math.abs(value).toFixed(1)}`;
    $('leakBefore').textContent = `${signed(result.before)} dBFS`;
    $('leakAfter').textContent = `${signed(result.after)} dBFS`;
    $('leakDifference').textContent = `${signed(result.reduce)} dB`;
    status.textContent = t(`leak.${result.status}`);
}

function analyze(samples, rate, signal) {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
        const worker = new Worker(new URL('./leak-calibration-worker.js', import.meta.url), {
            type: 'module',
        });
        const timeout = setTimeout(() => finish(reject, Error(t('leak.error'))), 12000);
        const cancel = () => finish(reject, signal.reason);
        function finish(done, value) {
            clearTimeout(timeout);
            signal.removeEventListener('abort', cancel);
            worker.terminate();
            done(value);
        }
        worker.onmessage = ({ data }) =>
            data.error ? finish(reject, Error(t('leak.error'))) : finish(resolve, data.result);
        worker.onerror = () => finish(reject, Error(t('leak.error')));
        signal.addEventListener('abort', cancel, { once: true });
        worker.postMessage({ rate, samples }, [samples.buffer]);
    });
}

async function capture(player, index, id, output, signal) {
    const context = new AudioContext();
    const standby = [player.bgm, $('standbyVideo')];
    const muted = standby.map((el) => el.muted);
    standby.forEach((el) => {
        el.muted = true;
    });
    let source, sourceStarted, mic, receive;
    try {
        await context.resume();
        signal.throwIfAborted();
        if (!(await selectOutput(context, output)) && output) throw Error(t('leak.output'));
        signal.throwIfAborted();
        mic = await openMicrophone(
            context,
            id,
            {
                echoCancellation: $('echoCancellation').checked,
                noiseSuppression: $('noiseSuppression').checked,
                micVolume: 0,
            },
            index,
            (data) => receive?.(data),
            { measurement: true },
        );
        signal.throwIfAborted();
        const keyOutput = await leakOutputKey(context);
        if (!keyOutput || !mic.settings.deviceId) throw Error(t('leak.output'));
        signal.throwIfAborted();
        const rate = context.sampleRate;
        const { channels } = calibrationSignal(rate);
        const samples = new Float32Array(channels[0].length);
        const audio = context.createBuffer(2, samples.length, rate);
        channels.forEach((channel, i) => audio.copyToChannel(channel, i));
        source = context.createBufferSource();
        source.buffer = audio;
        source.connect(context.destination);
        const first = Math.ceil((context.currentTime + 0.25) * rate);
        await new Promise((resolve, reject) => {
            let copied = 0;
            const timeout = setTimeout(
                () => finish(reject, Error(t('leak.capture'))),
                9000 + 1000 * audio.duration,
            );
            const cancel = () => finish(reject, signal.reason);
            function finish(done, value) {
                clearTimeout(timeout);
                receive = null;
                signal.removeEventListener('abort', cancel);
                done(value);
            }
            signal.addEventListener('abort', cancel, { once: true });
            receive = ({ samples: chunk, firstFrame }) => {
                const from = Math.max(first, firstFrame);
                const to = Math.min(first + samples.length, firstFrame + chunk.length);
                if (to <= from) return;
                if (from - first !== copied) return finish(reject, Error(t('leak.capture')));
                samples.set(chunk.subarray(from - firstFrame, to - firstFrame), copied);
                copied += to - from;
                if (copied === samples.length) finish(resolve);
            };
            status.textContent = t('leak.recording');
            source.start(first / rate);
            sourceStarted = true;
        });
        return { samples, rate, key: leakProfileKey(keyOutput, mic, rate) };
    } finally {
        if (source) {
            if (sourceStarted) source.stop();
            source.disconnect();
        }
        mic?.stop();
        standby.forEach((el, i) => {
            el.muted = muted[i];
        });
        if (context.state !== 'closed') await context.close();
    }
}

export function setupLeakCalibration(player) {
    start.disabled = true;
    target.disabled = true;
    if (!player) {
        status.textContent = t('leak.main');
        target.add(new Option(t('leak.main'), ''));
    }
    if (!player) return;
    const cancel = () => current?.abort();
    player.cancelLeakCalibration = cancel;
    function refreshTarget() {
        const previous = selected();
        const options = inputs.map((id, index) => {
            const device = $(id);
            const name = device.selectedOptions[0]?.textContent || '—';
            const option = new Option(`MIC ${index + 1} · ${name}`, String(index));
            option.disabled = !device.options.length || device.value === 'off';
            return option;
        });
        target.replaceChildren(...options);
        target.selectedIndex = options[previous]?.disabled === false
            ? previous : options.findIndex((o) => !o.disabled);
        target.disabled = target.selectedIndex < 0;
        if (target.disabled) target.add(new Option(t('leak.micOff'), '', true, true));
        start.disabled = target.disabled || Boolean(current);
    }
    target.addEventListener('devicesloaded', () => {
        cancel();
        results.clear();
        renderResult(null);
        status.textContent = '';
        refreshTarget();
    });
    stop.onclick = cancel;
    $('settingsDialog').addEventListener('close', cancel);
    for (const id of ['micTestStart', 'micLatencyTestStart'])
        $(id).addEventListener('click', cancel);
    for (const id of [
        'output',
        'mic',
        'mic1',
        'mic2',
        'mic3',
        'echoCancellation',
        'noiseSuppression',
        'leakMicIndex',
    ]) {
        $(id).addEventListener('change', () => {
            cancel();
            if (id !== 'leakMicIndex') results.clear();
            refreshTarget();
            status.textContent = '';
            renderResult(results.get(selected()));
        });
    }
    start.onclick = async () => {
        if (current) return;
        if (player.phase !== 'idle') {
            status.textContent = t('leak.idle');
            return;
        }
        const index = selected(),
            id = $(inputs[index]).value;
        if (id === 'off') {
            status.textContent = t('leak.micOff');
            return;
        }
        current = new AbortController();
        const { signal } = current;
        start.disabled = true;
        stop.disabled = false;
        renderResult(null);
        status.textContent = t('leak.preparing');
        try {
            await stopMicTest();
            signal.throwIfAborted();
            const captured = await capture(player, index, id, $('output').value, signal);
            status.textContent = t('leak.analyzing');
            const result = await analyze(captured.samples, captured.rate, signal);
            signal.throwIfAborted();
            const profile = {
                ...result,
                version: LEAK_VERSION,
                key: captured.key,
                rate: captured.rate,
                channel: index,
                measuredAt: Date.now(),
            };
            if (result.status === 'ready' && !validLeakProfile(profile))
                result.status = 'uncertain';
            const saved = result.status === 'ready';
            await change('leakProfile', { profile: saved ? profile : null, key: captured.key });
            results.set(index, result);
            if (index === selected() && !signal.aborted) renderResult(result);
        } catch (error) {
            if (index === selected())
                status.textContent = signal.aborted ? t('leak.canceled') : userMessage(error);
        } finally {
            current = null;
            refreshTarget();
            stop.disabled = true;
        }
    };
}
