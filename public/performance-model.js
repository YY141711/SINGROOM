// SPDX-License-Identifier: GPL-3.0-only
export const MIC_COLORS = ['#ff70aa', '#65c7ff', '#ffe079', '#be95ff'];
export function pitchColor(index, error) {
    const hex = MIC_COLORS[index] || MIC_COLORS[0],
        factor = error <= 0.6 ? 1 : error <= 1.2 ? 0.68 : 0.32;
    return (
        '#' +
        hex
            .slice(1)
            .match(/../g)
            .map((x) =>
                Math.round(parseInt(x, 16) * factor)
                    .toString(16)
                    .padStart(2, '0'),
            )
            .join('')
    );
}
export function introductionBeforeAudio(cues, native = false) {
    const starts = cues
        .filter(
            (c) =>
                !['interlude', 'line-reset'].includes(c.kind) &&
                c.matched !== false &&
                Number.isFinite(c.start),
        )
        .map((c) => (Number.isFinite(c.displayAt) ? c.displayAt : Math.max(0, c.start - 0.4)));
    return native || (starts.length > 0 && Math.min(...starts) < 4.5);
}
export function shiftScore(song, delta) {
    if (!Number.isFinite(delta) || Math.abs(delta) > 10) throw Error('採点補正を確認してください');
    if ((song.notes || []).some((n) => n.start + delta < 0))
        throw Error('最初の採点ノートが0秒より前になります');
    return {
        ...song,
        scoreOffset: Math.round(((song.scoreOffset || 0) + delta) * 1000) / 1000,
        notes: (song.notes || []).map((n) => ({
            ...n,
            start: n.start + delta,
            end: n.end + delta,
        })),
    };
}
export function combineResults(results) {
    const valid = results.map((x) => x.result).filter((r) => r.valid);
    if (!valid.length) return { valid: false, message: '採点できる歌声が不足しています。' };
    const result = { valid: true, combined: true, microphones: valid.length };
    result.microphoneReports = results
        .filter((r) => r.result.valid)
        .map((r) => ({ mic: r.mic, result: r.result }));
    for (const key of [
        'score',
        'accuracy',
        'stability',
        'dynamic',
        'expression',
        'rhythm',
        'longTone',
        'technique',
        'vibratoLongTone',
        'coverage',
    ]) {
        const values = valid.map((r) => r[key]).filter(Number.isFinite);
        result[key] = values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
    }
    for (const key of ['scoops', 'turns', 'falls'])
        result[key] = valid.reduce((s, r) => s + (r[key] || 0), 0);
    result.songRange = valid.find((r) => r.songRange)?.songRange || null;
    result.vibratos = valid.flatMap((r) => r.vibratos || []);
    result.events = valid.flatMap((r) => r.events || []);
    result.range = [
        Math.min(...valid.map((r) => r.range[0])),
        Math.max(...valid.map((r) => r.range[1])),
    ];
    if (valid.every((r) => Number.isFinite(r.aiBonus?.base))) {
        const base = Math.round(
            (valid.reduce((sum, r) => sum + r.aiBonus.base, 0) * 100) / valid.length,
        );
        result.aiBonus = {
            base: base / 100,
            applied: (Math.round(result.score * 100) - base) / 100,
        };
        result.score = Math.round(result.score * 100) / 100;
    }
    result.comment =
        valid.length +
        '本のマイクの有効な採点を平均しました。 ' +
        [...new Set(valid.map((r) => r.comment))].join(' ');
    return result;
}
export function bgmTracks(settings, kind) {
    if (kind === 'standby' && Array.isArray(settings.standbyBgms))
        return settings.standbyBgms
            .filter((x) => x && typeof x.url === 'string' && x.url)
            .map((x) => ({
                url: x.url,
                name: x.name || '待機BGM',
                volume: Number.isFinite(x.volume) ? Math.max(0, Math.min(1, x.volume)) : 1,
            }));
    const url = settings[kind + 'Bgm'];
    if (typeof url !== 'string' || !url) return [];
    let name = url.split('/').at(-1);
    try {
        name = decodeURIComponent(name);
    } catch {}
    return [
        {
            url,
            volume: Number.isFinite(settings[kind + 'TrackVolume'])
                ? Math.max(0, Math.min(1, settings[kind + 'TrackVolume']))
                : 1,
            name: settings[kind + 'BgmName'] || name,
        },
    ];
}
