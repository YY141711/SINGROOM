// SPDX-License-Identifier: GPL-3.0-only
// Independent passes never modify another row or apply a global transform twice.
export function stampRow(cues, index, part, time) {
    if (!cues[index] || !Number.isFinite(time) || time < 0)
        throw Error('行と再生時刻を確認してください');
    const c = cues[index];
    if (part === 'start') {
        if (index && Number.isFinite(cues[index - 1].start) && time < cues[index - 1].start)
            throw Error('前の行より後の開始時刻を指定してください');
        c.start = time;
        if (!Number.isFinite(c.end) || c.end <= time) c.end = time + 0.5;
    } else if (part === 'end') {
        if (!Number.isFinite(c.start) || time <= c.start)
            throw Error('終了はこの行の開始より後にしてください');
        c.end = time;
    } else throw Error('開始または終了を指定してください');
    delete c.words;
    c.matched = true;
    c.status = 'manual';
    c.timing_source = 'manual';
    return c;
}
