import { t as uiText } from './i18n.js';
// SPDX-License-Identifier: GPL-3.0-only
import { selectOutput, userMessage } from './user-errors.js';
import { VoiceLatencyTrial, latencyEstimate } from './mic-latency-model.js';
import { $, toast } from './shared.js';
import { openMicrophone, analyzeMicrophone } from './microphone.js';
import { noteName } from './engine.js';
let latencyMode = false,
    trial = null,
    latencySamples = [],
    latencyFrame = 0,
    latencyIndex = 0,
    latencyValue = null,
    latencyMicIndex = 0,
    latencyRun = 0;
let microphone = null,
    ctx = null,
    serial = 0,
    pendingTimer;
export async function stopMicTest() {
    serial++;
    cancelAnimationFrame(latencyFrame);
    latencyRun++;
    trial = null;
    latencyMode = false;
    clearTimeout(pendingTimer);
    microphone?.stop();
    microphone = null;
    const c = ctx;
    ctx = null;
    $('micTestStart').disabled = false;
    $('micTestStop').disabled = true;
    if (c) await c.close();
}
$('micTestStart').onclick = async () => {
    stopMicTest().catch(() => {});
    const token = serial,
        index = Number($('micTestIndex').value),
        id = $(['mic', 'mic1', 'mic2', 'mic3'][index]).value;
    if (id === 'off') return toast(uiText('mic-test.cfa2f7cab8e9'));
    $('micTestStart').disabled = true;
    $('micTestStop').disabled = false;
    pendingTimer = setTimeout(() => {
        if (token === serial && !microphone) {
            stopMicTest();
            $('micTestStatus').textContent = uiText('mic-test.dc099f8a8b45');
        }
    }, 15000);
    $('micTestStatus').textContent = uiText('mic-test.3a3106b5c1d7');
    ctx = new AudioContext();
    const activeContext = ctx;
    try {
        await ctx.resume();
        await selectOutput(ctx, $('output').value, toast);
        const settings = {
                gate: Number($('gate').value),
                experimentalCenteredPitch: $('experimentalCenteredPitch').checked,
                noiseSuppression: $('noiseSuppression').checked,
                echoCancellation: $('echoCancellation').checked,
                echoEnabled: $('echoEnabled').checked,
                echoLevel: Number($('echoLevel').value),
                echoDelay: Number($('echoDelay').value),
            },
            m = await openMicrophone(ctx, id, settings, index, ({ samples, audioTime }) => {
                if (token !== serial || !microphone) return;
                if (latencyMode) {
                    const rms = Math.sqrt(
                        samples.reduce((sum, x) => sum + x * x, 0) / samples.length,
                    );
                    $('micLevel').value = Math.min(1, rms * 5);
                    const captured =
                        performance.now() / 1000 -
                        Math.max(0, activeContext.currentTime - audioTime) -
                        samples.length / (2 * activeContext.sampleRate);
                    trial?.frame(captured, rms);
                    return;
                }
                const p = analyzeMicrophone(
                    microphone,
                    samples,
                    activeContext.sampleRate,
                    settings,
                );
                $('micLevel').value = Math.min(1, p.rms * 5);
                $('micTestNote').textContent = noteName(p.midi);
                $('micTestPitch').textContent =
                    p.midi === null
                        ? uiText('mic-test.ddbca4945e8f')
                        : p.hz.toFixed(1) +
                          uiText('mic-test.0dee45580fab') +
                          Math.round(p.confidence * 100) +
                          '%';
                const peak = samples.reduce((a, x) => Math.max(a, Math.abs(x)), 0);
                $('micTestStatus').textContent =
                    peak > 0.98
                        ? uiText('mic-test.70bffe056409')
                        : p.rms < settings.gate && !(p.quietRetry && p.midi !== null)
                          ? uiText('mic-test.ac510b67ec15')
                          : settings.echoEnabled
                            ? uiText('mic-test.1750e6b85b1f')
                            : uiText('mic-test.3d162ddc9a96');
            });
        if (token !== serial) {
            m.stop();
            return;
        }
        clearTimeout(pendingTimer);
        microphone = m;
        $('micTestStop').disabled = false;
        $('micTestDevice').textContent =
            'MIC ' +
            (index + 1) +
            ' · ' +
            (m.settings.sampleRate || ctx.sampleRate) +
            uiText('mic-test.de6ce90d6eac') +
            (m.settings.noiseSuppression
                ? uiText('mic-test.3ac909bffc99')
                : uiText('mic-test.b87cb5e6af5f')) +
            (settings.noiseSuppression ? uiText('mic.noisePitchTest') : '');
    } catch (e) {
        if (token === serial) {
            await stopMicTest();
            $('micTestStatus').textContent = userMessage(e);
            toast(e.message);
        }
    }
};
$('micTestStop').onclick = () => {
    stopMicTest();
    $('micTestStatus').textContent = uiText('mic-test.34dc6f35e8f4');
};
$('micTestIndex').onchange = stopMicTest;
$('noiseSuppression').addEventListener('change', stopMicTest);
$('echoCancellation').addEventListener('change', stopMicTest);
for (const id of ['echoEnabled', 'echoLevel', 'echoDelay'])
    $(id).addEventListener('change', stopMicTest);
new MutationObserver(() => {
    if (!$('settingsDialog').open) stopMicTest();
}).observe($('settingsDialog'), { attributes: true, attributeFilter: ['open'] });

$('micLatencyTestStart').onclick = async () => {
    await $('micTestStart').onclick();
    if (!microphone) return;
    latencyMode = true;
    latencySamples = [];
    latencyValue = null;
    latencyIndex = 0;
    latencyMicIndex = Number($('micTestIndex').value);
    const run = ++latencyRun;
    $('micLatencyTestPanel').hidden = false;
    $('micLatencyTestPanel').scrollIntoView({ block: 'center', behavior: 'smooth' });
    $('micLatencyApply').disabled = true;
    $('micTestStatus').textContent = uiText('mic-test.45f03f29751f');
    const next = () => {
        if (run !== latencyRun || !microphone) return;
        if (latencyIndex >= 6) {
            latencyValue = latencyEstimate(latencySamples);
            $('micLatencyCue').textContent = uiText('mic-test.877333f740ee');
            $('micLatencyCue').dataset.active = 'false';
            $('micLatencyTestStatus').textContent =
                latencyValue === null
                    ? uiText('mic-test.dbfdb75ffac5')
                    : uiText('mic-test.a0e064efa97f') +
                      latencyValue +
                      'ms（' +
                      latencySamples.length +
                      uiText('mic-test.3ef0748953c8');
            $('micLatencyApply').disabled = latencyValue === null;
            latencyMode = false;
            trial = null;
            return;
        }
        let cueAt = performance.now() / 1000 + 2;
        trial = new VoiceLatencyTrial(cueAt, Number($('gate').value) || 0.015);
        let shown = false;
        const current = trial;
        $('micLatencyCue').textContent = uiText('mic-test.59bbcf25018c');
        $('micLatencyCue').dataset.active = 'false';
        $('micLatencyTestStatus').textContent = latencyIndex + 1 + uiText('mic-test.4370ecd1aaea');
        const tick = () => {
            if (run !== latencyRun || !microphone) return;
            const now = performance.now() / 1000;
            if (!shown && now >= cueAt) {
                shown = true;
                cueAt = now;
                current.cueTime = now;
                $('micLatencyCue').textContent = uiText('mic-test.dc5a4d3d82f7');
                $('micLatencyCue').dataset.active = 'true';
            }
            if (shown && now > cueAt + 1.7) {
                if (current.result !== null) latencySamples.push(current.result);
                latencyIndex++;
                next();
            } else latencyFrame = requestAnimationFrame(tick);
        };
        latencyFrame = requestAnimationFrame(tick);
    };
    next();
};
$('micLatencyApply').onclick = () => {
    if (latencyValue === null) return;
    $('micLatency' + latencyMicIndex).value = latencyValue;
    toast('MIC ' + (latencyMicIndex + 1) + uiText('mic-test.fd33c4f658b5'));
};
