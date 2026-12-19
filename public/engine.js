// SPDX-License-Identifier: GPL-3.0-only
import { unpitchedGaps } from './scoring-observations.js';
import {
    scoringPolicy,
    scorableReference,
    pitchCredit,
    pitchJudgement,
    periodicVibrato,
    phraseDiagnostics,
} from './scoring-policy.js';
// Match whole non-singing markers only; VCV aliases such as "aが" / "a が" stay intact.
export const ignoredUstLyric = (value) =>
    /^(?:r|br[0-9]*|breath[0-9]*|pau|sil|[-・])$/i.test(String(value ?? '').trim());
export function parseUST(buffer) {
    let s = new TextDecoder('utf-8').decode(buffer);
    if (s.includes('�')) s = new TextDecoder('shift-jis').decode(buffer);
    let bpm = 120,
        t = 0,
        notes = [];
    for (const block of s.split(/\[#/).slice(1)) {
        const end = block.indexOf(']'),
            id = block.slice(0, end),
            p = Object.fromEntries(
                block
                    .slice(end + 1)
                    .trim()
                    .split(/\r?\n/)
                    .map((l) => {
                        const i = l.indexOf('=');
                        return [l.slice(0, i), l.slice(i + 1)];
                    }),
            );
        if (p.Tempo && Number(p.Tempo) > 0) bpm = Number(p.Tempo);
        if (!/^\d+$/.test(id)) continue;
        const dur = ((Number(p.Length) / 480) * 60) / bpm;
        if (!Number.isFinite(dur) || dur <= 0) continue;
        if (!ignoredUstLyric(p.Lyric) && Number.isFinite(Number(p.NoteNum)))
            notes.push({
                start: t,
                end: t + dur,
                midi: Number(p.NoteNum),
                lyric: p.Lyric || '',
                tempo: bpm,
                lengthTicks: Number(p.Length),
            });
        t += dur;
    }
    if (!notes.length) throw Error('USTに有効なノートがありません');
    return [{ name: 'UST ボーカル', notes }];
}
export function parseMIDI(buffer) {
    const v = new DataView(buffer),
        b = new Uint8Array(buffer);
    let p = 0;
    const str = (n) => {
            const r = String.fromCharCode(...b.slice(p, p + n));
            p += n;
            return r;
        },
        u16 = () => {
            const x = v.getUint16(p);
            p += 2;
            return x;
        },
        u32 = () => {
            const x = v.getUint32(p);
            p += 4;
            return x;
        },
        vl = () => {
            let x = 0,
                c,
                n = 0;
            do {
                c = b[p++];
                if (c === undefined || ++n > 4) throw Error('MIDIが壊れています');
                x = (x << 7) | (c & 127);
            } while (c & 128);
            return x;
        };
    if (str(4) !== 'MThd') throw Error('MIDI形式ではありません');
    const len = u32(),
        format = u16(),
        count = u16(),
        ppq = u16();
    if (format > 1 || ppq & 0x8000) throw Error('MIDI format 0/1・PPQのみ対応です');
    p += len - 6;
    const tempos = [{ tick: 0, tempo: 500000 }],
        tracks = [];
    for (let k = 0; k < count; k++) {
        if (str(4) !== 'MTrk') throw Error('MIDI track不正');
        const length = u32(),
            end = p + length;
        let tick = 0,
            running = 0,
            name = 'Track ' + (k + 1),
            events = [];
        while (p < end) {
            tick += vl();
            let status = b[p++];
            if (status < 128) {
                p--;
                status = running;
            } else if (status < 240) running = status;
            if (status === 255) {
                const type = b[p++],
                    l = vl();
                if (type === 81 && l === 3)
                    tempos.push({ tick, tempo: (b[p] << 16) | (b[p + 1] << 8) | b[p + 2] });
                if (type === 3) name = new TextDecoder().decode(b.slice(p, p + l));
                p += l;
            } else if (status === 240 || status === 247) {
                const l = vl();
                p += l;
            } else {
                if (!status) throw Error('MIDI running status不正');
                const type = status >> 4,
                    ch = status & 15,
                    a = b[p++],
                    c = type === 12 || type === 13 ? 0 : b[p++];
                if ((type === 8 || type === 9) && ch !== 9)
                    events.push({ tick, note: a, on: type === 9 && c > 0, ch });
            }
        }
        tracks.push({ name, events });
        p = end;
    }
    tempos.sort((a, b) => a.tick - b.tick);
    const sec = (tick) => {
        let t = 0,
            last = 0,
            tempo = 500000;
        for (const e of tempos) {
            if (e.tick > tick) break;
            t += (((e.tick - last) / ppq) * tempo) / 1e6;
            last = e.tick;
            tempo = e.tempo;
        }
        return t + (((tick - last) / ppq) * tempo) / 1e6;
    };
    return tracks
        .map((tr) => {
            let active = new Map(),
                notes = [];
            for (const e of tr.events) {
                const id = e.ch + ':' + e.note;
                if (e.on) active.set(id, e.tick);
                else if (active.has(id)) {
                    let start = sec(active.get(id)),
                        end = sec(e.tick);
                    if (end > start) notes.push({ start, end, midi: e.note });
                    active.delete(id);
                }
            }
            return { name: tr.name, notes: notes.sort((a, b) => a.start - b.start) };
        })
        .filter((t) => t.notes.length);
}
export function lyrics(text) {
    const out = [];
    if (text.includes('-->')) {
        for (const block of text.replace(/\r/g, '').split(/\n\s*\n/)) {
            const lines = block.split('\n'),
                i = lines.findIndex((l) => l.includes('-->'));
            if (i < 0) continue;
            const a = lines[i].match(/(\d+):(\d+):(\d+)[,.](\d+)/);
            if (a)
                out.push({
                    time: +a[1] * 3600 + +a[2] * 60 + +a[3] + Number('0.' + a[4]),
                    text: lines.slice(i + 1).join(' '),
                });
        }
    } else {
        const offset = Number(text.match(/\[offset:([+-]?\d+)\]/)?.[1] || 0) / 1000;
        for (const line of text.split(/\r?\n/)) {
            for (const m of line.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g))
                out.push({
                    time: +m[1] * 60 + +m[2] - offset,
                    text: line.replace(/\[[^\]]*\]/g, '').trim(),
                });
        }
    }
    return out.sort((a, b) => a.time - b.time);
}
export function pitch(samples, rate, gate = 0.015, target = null) {
    let mean = 0,
        power = 0;
    for (const x of samples) {
        mean += x;
        power += x * x;
    }
    mean /= samples.length;
    const rms = Math.sqrt(power / samples.length);
    if (samples.length < 64 || rms < gate) return { midi: null, hz: null, rms, confidence: 0 };
    const step = Math.max(1, Math.floor(rate / 16000)),
        sr = rate / step,
        n = Math.floor(samples.length / step),
        x = new Float32Array(n);
    for (let i = 0; i < n; i++) {
        let sum = 0;
        for (let j = 0; j < step; j++) sum += samples[i * step + j] - mean;
        x[i] = sum / step;
    }
    const min = Math.max(3, Math.floor(sr / 4000)),
        max = Math.min(Math.floor(sr / 40), Math.floor(n / 2) - 1),
        span = n - max,
        d = new Float64Array(max + 1);
    let sum = 0;
    d[0] = 1;
    for (let lag = 1; lag <= max; lag++) {
        let delta = 0;
        for (let i = 0; i < span; i++) delta += (x[i] - x[i + lag]) ** 2;
        sum += delta;
        d[lag] = sum ? (delta * lag) / sum : 1;
    }
    let lag = 0;
    for (let i = min; i < max; i++) {
        if (d[i] < 0.18) {
            while (i + 1 <= max && d[i + 1] < d[i]) i++;
            lag = i;
            break;
        }
    }
    if (!lag) {
        for (let i = min; i <= max; i++) if (!lag || d[i] < d[lag]) lag = i;
        if (d[lag] > 0.28)
            return { midi: null, hz: null, rms, confidence: Math.max(0, 1 - d[lag]) };
    }
    const candidate = (l) => {
        const left = d[l - 1],
            right = d[l + 1] ?? d[l],
            den = 2 * (left - 2 * d[l] + right),
            offset = den ? (left - right) / den : 0,
            hz = sr / (l + Math.max(-1, Math.min(1, offset)));
        return { midi: 69 + 12 * Math.log2(hz / 440), hz, rms, confidence: Math.max(0, 1 - d[l]) };
    };
    // Multiples of the same period are not independent voices. Reference proximity
    // must never turn these aliases into invented lower notes.
    let result = candidate(lag);
    if (Number.isFinite(target)) {
        const candidates = [result];
        for (let l = min + 1; l < max; l++) {
            const period = sr / result.hz,
                multiple = Math.round(l / period),
                alias = multiple >= 2 && Math.abs(l - period * multiple) <= 1 + multiple * 0.1;
            if (!alias && d[l] < 0.25 && d[l] <= d[l - 1] && d[l] < d[l + 1])
                candidates.push(candidate(l));
        }
        result = closestPitch(candidates, target);
    }
    return result;
}
const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0),
    clamp = (x) => Math.max(0, Math.min(100, x));
export function scoringPitch(midi, target, octaves = true) {
    return Number.isFinite(midi) && Number.isFinite(target) && octaves
        ? midi - 12 * Math.round((midi - target) / 12)
        : midi;
}
export function evaluate(frames, notes, key = 0, octaves = true, options = {}) {
    const policy = scoringPolicy(options.policy);
    const songRange = notes.length
        ? [Math.min(...notes.map((n) => n.midi + key)), Math.max(...notes.map((n) => n.midi + key))]
        : null;
    const rawFrames = frames;
    frames = frames.map((f) => ({ ...f, midi: scoringPitch(f.midi, f.target, octaves) }));
    const all = frames.filter(
            (f) => f.target !== null && Number.isFinite(f.target) && index(f.t) >= 0,
        ),
        voiced = all.filter((f) => Number.isFinite(f.midi) && (f.confidence ?? 1) >= 0.75);
    if (voiced.length < 15)
        return {
            valid: false,
            version: 3,
            policy,
            songRange,
            scoringPipeline: options.centeredPitch ? 'reference-370-centered-2' : 'reference-370',
            ...(options.noisePitchScreen ? { noisePitchScreen: options.noisePitchScreen } : {}),
            ...(options.leakWindows ? { accompanimentLeakWindows: options.leakWindows } : {}),
            ...(options.leakPitchGuard
                ? {
                      accompanimentPitchGuard: 1,
                      accompanimentPitchRejects: options.leakPitchRejects || 0,
                  }
                : {}),
            reason: notes.some((n) => scorableReference(n, policy.referenceConfidence))
                ? 'voice'
                : 'reference-confidence',
            message:
                '採点できる歌声が不足しています。マイクテストと入力しきい値を確認してください。',
        };
    // Exclude short unpitched consonants only when actual measurements on both
    // sides agree. Retain silence, long gaps and unstable gaps in the denominator.
    const neutral = unpitchedGaps(all),
        grace = neutral.size;
    const weights = voiced.map((f) => {
        const n = notes[index(f.t)],
            edge = Math.min(0.08, (n.end - n.start) * 0.15);
        return f.t < n.start + edge || f.t > n.end - edge ? 0.4 : 1;
    });
    const accuracy =
            voiced.reduce(
                (sum, f, i) => sum + pitchCredit((f.midi - f.target) * 100, policy) * weights[i],
                0,
            ) /
            Math.max(
                0.001,
                weights.reduce((a, b) => a + b, 0),
            ),
        coverage = voiced.length / Math.max(1, all.length - grace),
        bins = notes.map(() => []),
        allBins = notes.map(() => []);
    function index(t) {
        let l = 0,
            r = notes.length - 1;
        while (l <= r) {
            const m = (l + r) >> 1;
            if (notes[m].start <= t) l = m + 1;
            else r = m - 1;
        }
        return r >= 0 && t < notes[r].end && scorableReference(notes[r], policy.referenceConfidence)
            ? r
            : -1;
    }
    for (const f of all) {
        const i = index(f.t);
        if (i < 0) continue;
        if (!neutral.has(f)) allBins[i].push(f);
        if (Number.isFinite(f.midi) && (f.confidence ?? 1) >= 0.75) bins[i].push(f);
    }
    // Reward a continuous approach to the target rather than isolated jumps.
    function motionQuality(points, direction) {
        let smooth = 0;
        for (let i = 1; i < points.length; i++) {
            const step = direction * (points[i].midi - points[i - 1].midi);
            if (points[i].t - points[i - 1].t <= 0.12 && step >= -0.06 && step <= 0.8) smooth++;
        }
        return smooth / (points.length - 1);
    }
    let scoops = 0,
        turns = 0,
        falls = 0,
        events = [],
        vibratos = [],
        longs = [],
        stable = [],
        rhythms = [],
        rhythmOffsets = [];
    for (let ni = 0; ni < notes.length; ni++) {
        const n = notes[ni],
            a = bins[ni].map((f) =>
                Number.isFinite(f.rawMidi) &&
                Math.abs(scoringPitch(f.rawMidi, f.target, octaves) - f.midi) < 1.2
                    ? { ...f, midi: scoringPitch(f.rawMidi, f.target, octaves) }
                    : f,
            ),
            observed = allBins[ni];
        if (a.length < 5) continue;
        const head = a.filter((f) => f.t < n.start + 0.4),
            target = n.midi + key;
        if (
            head.length > 3 &&
            head[0].midi < target - 0.7 &&
            head.at(-1).midi - head[0].midi > 0.6 &&
            Math.abs(head.at(-1).midi - target) < 0.5
        ) {
            scoops++;
            events.push({
                type: 'scoop',
                quality: motionQuality(head, 1) * (1 - Math.abs(head.at(-1).midi - target)),
                time: head.at(-1).t,
                midi: head.at(-1).midi,
                noteIndex: ni,
            });
        }
        const ending = a.filter((f) => f.t >= Math.max(n.start, n.end - 0.4)),
            anchor = a.filter(
                (f) => f.t >= n.end - 0.65 && f.t < n.end - 0.3 && Math.abs(f.midi - target) < 0.6,
            );
        if (
            anchor.length >= 3 &&
            ending.length >= 4 &&
            ending.at(-1).t >= n.end - 0.13 &&
            ending.at(-1).midi < target - 0.8 &&
            ending[0].midi - ending.at(-1).midi > 0.8 &&
            ending.slice(1).filter((f, i) => f.midi < ending[i].midi + 0.06).length /
                (ending.length - 1) >
                0.7
        ) {
            falls++;
            events.push({
                type: 'fall',
                quality: motionQuality(ending, -1) * Math.min(1, anchor.length / 5),
                time: ending.at(-1).t,
                midi: ending.at(-1).midi,
                noteIndex: ni,
            });
        }
        if (observed.some((f) => f.t < n.start + 0.12)) {
            const phraseEntry = ni === 0 || n.start - notes[ni - 1].end > 0.15;
            const onset =
                phraseEntry &&
                options.onsets?.reduce((best, t) => {
                    const distance = Math.abs(t - n.start);
                    return distance <= 0.4 && (best === null || distance < Math.abs(best - n.start))
                        ? t
                        : best;
                }, null);
            const first = a[0];
            const delay = Number.isFinite(onset)
                ? onset - n.start
                : first
                  ? first.t - n.start
                  : null;
            rhythms.push(
                delay === null ? 0 : clamp(100 - Math.max(0, Math.abs(delay) - 0.08) * 160),
            );
            if (delay !== null) rhythmOffsets.push(delay * 1000);
        }
        const tail = a.filter((f) => f.t > n.start + 0.2),
            dev = tail.map((f) => f.midi - target);
        if (dev.length < 4) continue;
        const center = avg(dev),
            spread = Math.sqrt(avg(dev.map((x) => (x - center) ** 2)));
        const stableDev = bins[ni].filter((f) => f.t > n.start + 0.2).map((f) => f.midi - target),
            stableMean = avg(stableDev),
            stableSpread = Math.sqrt(avg(stableDev.map((x) => (x - stableMean) ** 2)));
        const periodic = periodicVibrato(tail);
        stable.push(
            clamp(100 - Math.max(0, (periodic?.residualSpread ?? stableSpread) - 0.22) * 55),
        );
        let crossings = [];
        for (let i = 1; i < tail.length; i++)
            if (dev[i - 1] <= center && dev[i] > center && tail[i].t - tail[i - 1].t < 0.12)
                crossings.push(tail[i].t);
        const span = tail.at(-1).t - tail[0].t,
            depth = Math.max(...dev) - Math.min(...dev),
            hz = (crossings.length - 1) / (crossings.at(-1) - crossings[0]);
        if (
            span > 0.6 &&
            crossings.length >= 3 &&
            hz >= 3.5 &&
            hz <= 8 &&
            depth > 0.18 &&
            depth < 2 &&
            periodic
        ) {
            const periods = crossings.slice(1).map((t, i) => t - crossings[i]),
                cv = Math.sqrt(avg(periods.map((x) => (x - avg(periods)) ** 2))) / avg(periods);
            vibratos.push({
                hz,
                depth,
                type: depth > 0.9 ? '深め' : hz > 6 ? '速め' : '自然',
                quality: clamp(100 - cv * 100),
                confidence: periodic.periodicity,
                start: tail[0].t,
                end: tail.at(-1).t,
            });
            events.push({
                type: 'vibrato',
                time: (tail[0].t + tail.at(-1).t) / 2,
                midi: target + center,
                noteIndex: ni,
            });
        } else if (span < 1.5 && depth > 1.1 && crossings.length >= 2) {
            turns++;
            events.push({
                type: 'turn',
                quality:
                    Math.max(0, 1 - Math.abs(tail.at(-1).midi - target)) * Math.min(1, 2 / depth),
                time: tail[Math.floor(tail.length / 2)].t,
                midi: target + center,
                noteIndex: ni,
            });
        }
        if (n.end - n.start >= 1.5 && a.at(-1).t - a[0].t >= 1.2) {
            // Judge a regular vibrato by its centre and residual instability.
            const error = periodic
                ? Math.abs(center) + periodic.residualSpread
                : avg(a.map((f) => Math.max(0.12, Math.abs(f.midi - f.target))));
            longs.push(
                (clamp(100 - Math.max(0, error - 0.12) * 40) * a.length) /
                    Math.max(1, observed.length),
            );
        }
    }
    const ornaments = events.reduce((sum, event) => {
        if (event.type === 'vibrato') return sum;
        const weight = event.type === 'turn' ? 3 : 2;
        return sum + weight * event.quality;
    }, 0);
    const phrases = phraseDiagnostics(all, notes, policy);
    const phraseLevels = phrases
        .filter((p) => p.coverage >= 0.5 && p.medianRms !== null)
        .map((p) => p.medianRms)
        .sort((a, b) => a - b);
    const phraseContrastDb =
        phraseLevels.length >= 3
            ? 20 *
              Math.log10(
                  phraseLevels[Math.floor(phraseLevels.length * 0.8)] /
                      phraseLevels[Math.floor(phraseLevels.length * 0.2)],
              )
            : null;
    const levels = voiced.map((f) => (Number.isFinite(f.rms) ? f.rms : 0)).sort((a, b) => a - b),
        rmsFloor = Math.max(1e-8, (levels[Math.floor(levels.length * 0.9)] || 0) * 0.01),
        globalDynamic = clamp(
            20 *
                Math.log10(
                    (levels[Math.floor(levels.length * 0.9)] + rmsFloor) /
                        (levels[Math.floor(levels.length * 0.1)] + rmsFloor),
                ) *
                5,
        ),
        dynamic =
            phraseContrastDb === null
                ? globalDynamic
                : globalDynamic * 0.75 + clamp(phraseContrastDb * 10) * 0.25,
        stability = stable.length ? avg(stable) : null,
        longTone = longs.length ? avg(longs) : null,
        technique = vibratos.length ? avg(vibratos.map((v) => v.quality)) : null,
        rhythm = rhythms.length ? avg(rhythms) : null,
        expression = clamp(dynamic * 0.75 + Math.min(25, ornaments + (technique ?? 0) * 0.15)),
        vibratoLongTone =
            longTone === null
                ? technique
                : technique === null
                  ? longTone
                  : longTone * 0.65 + technique * 0.35;
    const components = [
            [accuracy, 0.55],
            ...(stability === null ? [] : [[stability, 0.15]]),
            [expression, 0.1],
            ...(rhythm === null ? [] : [[rhythm, 0.1]]),
            ...(vibratoLongTone === null ? [] : [[vibratoLongTone, 0.1]]),
        ],
        rawScore = clamp(
            (components.reduce((s, [v, w]) => s + v * w, 0) /
                components.reduce((s, [, w]) => s + w, 0)) *
                (0.6 + 0.4 * coverage),
        );
    // Ease low totals before AI credit. Fade out the lift for sparse evidence
    // and near-zero scores so there is no guaranteed minimum for a few notes.
    const evidence = Math.min(1, coverage / 0.1) * (1 - Math.exp(-rawScore / 14));
    const score = rawScore + 0.56 * Math.max(0, 80 - rawScore) * evidence;
    const sorted = rawFrames
            .filter(
                (f) =>
                    Number.isFinite(f.midi) &&
                    Number.isFinite(f.target) &&
                    index(f.t) >= 0 &&
                    (f.confidence ?? 1) >= 0.75,
            )
            .map((f) => f.midi)
            .sort((a, b) => a - b),
        range = [
            sorted[Math.floor(sorted.length * 0.02)],
            sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.98))],
        ];
    const comments = [
        accuracy >= 90
            ? 'メロディを正確に捉えています。'
            : accuracy >= 70
              ? '跳躍する音の着地を丁寧に確認しましょう。'
              : '基準音を聴き、短いフレーズで音程を合わせましょう。',
        stability === null
            ? '長く伸ばす音で安定感を確認しましょう。'
            : stability >= 80
              ? '声の芯が安定しています。'
              : '息を一定に流す練習が音程の安定につながります。',
        rhythm !== null && rhythm < 70
            ? '音の入りを意識しましょう。常に遅れる場合はマイク遅延設定も確認してください。'
            : '',
        dynamic >= 65 ? '強弱の変化が表れています。' : '歌詞に合わせた強弱を意識してみましょう。',
        vibratos.length ? vibratos[0].type + 'のビブラートを検出しました。' : '',
        coverage < 0.6 ? '未検出区間が多いため、マイクの位置・入力音量を確認してください。' : '',
    ];
    const judgements = { perfect: 0, great: 0, good: 0, ok: 0, miss: 0 };
    for (const frame of voiced)
        judgements[pitchJudgement((frame.midi - frame.target) * 100, policy)]++;
    const delays = rhythmOffsets.sort((a, b) => a - b);
    return {
        version: 3,
        scoringPipeline: options.centeredPitch ? 'reference-370-centered-2' : 'reference-370',
        ...(options.noisePitchScreen ? { noisePitchScreen: options.noisePitchScreen } : {}),
        ...(options.leakWindows ? { accompanimentLeakWindows: options.leakWindows } : {}),
        ...(options.leakPitchGuard
            ? {
                  accompanimentPitchGuard: 1,
                  accompanimentPitchRejects: options.leakPitchRejects || 0,
              }
            : {}),
        policy,
        octaveScoring: octaves,
        judgements,
        phrases,
        valid: true,
        score,
        accuracy,
        stability,
        dynamic,
        expression,
        rhythm,
        longTone,
        technique,
        vibratoLongTone,
        scoops,
        turns,
        vibratos,
        coverage,
        diagnostics: {
            rawScore,
            phraseContrastDb,
            scoreScale: 'soft-low-v1',
            measuredFrames: voiced.length,
            observedFrames: all.length,
            briefUncertainFrames: grace,
            unpitchedConsonantFrames: grace,
            excludedReferenceNotes: notes.filter(
                (n) => !scorableReference(n, policy.referenceConfidence),
            ).length,
            meanCentError: avg(voiced.map((f) => Math.abs(f.midi - f.target) * 100)),
            medianOnsetDelayMs: delays.length ? delays[Math.floor(delays.length / 2)] : null,
            onsetDelaySpreadMs: delays.length
                ? Math.sqrt(avg(delays.map((d) => (d - avg(delays)) ** 2)))
                : null,
            onsetScope: options.onsets ? 'energy-phrase-and-note-entry' : 'note-entry-only',
            processing: options.processing || null,
        },
        range,
        songRange,
        falls,
        events,
        comment: comments.filter(Boolean).join(' '),
    };
}
export function noteName(m) {
    if (m === null || !Number.isFinite(m)) return '—';
    return (
        ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'][
            ((Math.round(m) % 12) + 12) % 12
        ] +
        (Math.floor(Math.round(m) / 12) - 1)
    );
}

export function closestPitch(candidates, target) {
    const valid = candidates.filter((p) => Number.isFinite(p.midi) && (p.confidence ?? 1) >= 0.75);
    if (!valid.length) return candidates[0] || { midi: null, hz: null, confidence: 0, rms: 0 };
    return valid.reduce((best, p) =>
        Number.isFinite(target)
            ? Math.abs(p.midi - target) < Math.abs(best.midi - target)
                ? p
                : best
            : (p.confidence ?? 1) > (best.confidence ?? 1)
              ? p
              : best,
    );
}
