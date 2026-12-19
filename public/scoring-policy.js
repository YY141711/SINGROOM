// SPDX-License-Identifier: GPL-3.0-only
export const DEFAULT_SCORING_POLICY = Object.freeze({
    perfect: 12.5,
    great: 25,
    good: 50,
    ok: 100,
    referenceConfidence: 0.5,
});
export function scoringPolicy(value = {}) {
    const policy = { ...DEFAULT_SCORING_POLICY };
    for (const key of Object.keys(policy))
        if (value[key] !== undefined) {
            if (!Number.isFinite(value[key])) throw Error('Invalid scoring threshold');
            policy[key] = value[key];
        }
    if (
        !(
            policy.perfect >= 1 &&
            policy.perfect < policy.great &&
            policy.great < policy.good &&
            policy.good < policy.ok &&
            policy.ok <= 200 &&
            policy.referenceConfidence >= 0 &&
            policy.referenceConfidence <= 1
        )
    )
        throw Error('Invalid scoring threshold order');
    return policy;
}
export function scorableReference(note, minimum = 0.5) {
    return (
        !!note &&
        !note.chorus &&
        note.kind !== 'interlude' &&
        note.scoring !== false &&
        (note.manualEdited === true ||
            !Number.isFinite(note.confidence) ||
            note.confidence >= minimum)
    );
}
export function pitchJudgement(cents, policy = DEFAULT_SCORING_POLICY) {
    const distance = Math.abs(cents);
    return ['perfect', 'great', 'good', 'ok'].find((key) => distance <= policy[key]) || 'miss';
}
export function pitchCredit(cents, policy = DEFAULT_SCORING_POLICY) {
    const limits = [0, policy.perfect, policy.great, policy.good, policy.ok, policy.ok + 100];
    const scores = [100, 100, 95, 85, 55, 0],
        distance = Math.abs(cents);
    for (let i = 1; i < limits.length; i++)
        if (distance <= limits[i])
            return (
                scores[i - 1] +
                ((scores[i] - scores[i - 1]) * (distance - limits[i - 1])) /
                    (limits[i] - limits[i - 1])
            );
    return 0;
}

// Gate transitions are timing observations, never inferred pitch. Release needs
// 80ms of quiet so individual consonants do not create repeated phrase onsets.
export class VoiceOnsets {
    constructor() {
        this.times = [];
        this.active = false;
        this.quietSince = null;
    }
    observe(t, rms, gate) {
        if (rms >= gate) {
            if (!this.active) this.times.push(t);
            this.active = true;
            this.quietSince = null;
        } else if (this.active) {
            this.quietSince ??= t;
            if (t - this.quietSince >= 0.08) this.active = false;
        }
    }
    truncate(t) {
        this.times = this.times.filter((time) => time < t);
        this.active = false;
        this.quietSince = null;
    }
}

export function periodicVibrato(frames) {
    if (frames.length < 12) return null;
    const from = frames[0].t,
        to = frames.at(-1).t,
        duration = to - from;
    if (duration < 0.65 || frames.some((f, i) => i && f.t - frames[i - 1].t > 0.12)) return null;
    const mean = frames.reduce((s, f) => s + f.midi, 0) / frames.length;
    const power = frames.reduce((s, f) => s + (f.midi - mean) ** 2, 0);
    if (power < 0.002 * frames.length) return null;
    let best = null;
    // Least-squares sinusoid distinguishes a regular modulation from random
    // jitter. Do not subtract it until both periodicity and cycle count pass.
    for (let hz = 3.5; hz <= 8; hz += 0.1) {
        if (duration * hz < 3) continue;
        let ss = 0,
            cc = 0,
            sc = 0,
            ys = 0,
            yc = 0;
        for (const f of frames) {
            const a = 2 * Math.PI * hz * (f.t - from),
                s = Math.sin(a),
                c = Math.cos(a),
                y = f.midi - mean;
            ss += s * s;
            cc += c * c;
            sc += s * c;
            ys += y * s;
            yc += y * c;
        }
        const determinant = ss * cc - sc * sc;
        if (determinant < 0.0001) continue;
        const a = (ys * cc - yc * sc) / determinant,
            b = (yc * ss - ys * sc) / determinant;
        const residual = frames.reduce((sum, f) => {
                const phase = 2 * Math.PI * hz * (f.t - from);
                return sum + (f.midi - mean - a * Math.sin(phase) - b * Math.cos(phase)) ** 2;
            }, 0),
            periodicity = 1 - residual / power,
            depth = 2 * Math.hypot(a, b);
        if (
            depth >= 0.18 &&
            depth <= 2 &&
            periodicity >= 0.72 &&
            (!best || periodicity > best.periodicity)
        )
            best = { hz, depth, periodicity, residualSpread: Math.sqrt(residual / frames.length) };
    }
    return best;
}

export function phraseDiagnostics(frames, notes, policy) {
    const groups = [];
    for (const n of notes) {
        if (!scorableReference(n, policy.referenceConfidence)) continue;
        let group = groups.at(-1);
        if (
            !group ||
            n.start - group.end > 0.5 ||
            (n.phraseId !== undefined && n.phraseId !== group.id)
        ) {
            group = { id: n.phraseId ?? groups.length, start: n.start, end: n.end, notes: [] };
            groups.push(group);
        }
        group.end = Math.max(group.end, n.end);
        group.notes.push(n);
    }
    let fi = 0;
    return groups.map((group) => {
        while (fi < frames.length && frames[fi].t < group.start) fi++;
        const list = [];
        let index = fi;
        while (index < frames.length && frames[index].t < group.end) list.push(frames[index++]);
        const voiced = list.filter((f) => Number.isFinite(f.midi) && (f.confidence ?? 1) >= 0.75);
        const levels = voiced
            .map((f) => f.rms)
            .filter((x) => Number.isFinite(x) && x > 0)
            .sort((a, b) => a - b);
        const errors = voiced.map((f) => (f.midi - f.target) * 100).sort((a, b) => a - b);
        const median = errors[Math.floor(errors.length / 2)];
        const coverage = list.length ? voiced.length / list.length : 0;
        const guidance =
            coverage < 0.5 || errors.length < 10
                ? 'input'
                : median > 40
                  ? 'high'
                  : median < -40
                    ? 'low'
                    : errors.filter((e) => Math.abs(e) <= 50).length >= errors.length * 0.8
                      ? 'steady'
                      : 'intervals';
        return {
            start: group.start,
            guidance,
            pitchMatch:
                guidance === 'input'
                    ? null
                    : errors.filter((e) => Math.abs(e) <= 50).length / errors.length,
            medianRms: levels.length >= 10 ? levels[Math.floor(levels.length / 2)] : null,
            end: group.end,
            matched: voiced.length >= 5,
            coverage,
            meanCentError: voiced.length
                ? voiced.reduce((s, f) => s + Math.abs(f.midi - f.target) * 100, 0) / voiced.length
                : null,
        };
    });
}
