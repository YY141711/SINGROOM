// SPDX-License-Identifier: GPL-3.0-only
export const keyValue = (n) => Math.max(-6, Math.min(6, Math.round(Number(n) || 0)));
export function queueEntry(value) {
    return {
        id: crypto.randomUUID(),
        songId: typeof value === 'string' ? value : value.songId,
        key: keyValue(value?.key),
        userId: value?.userId || 'guest',
        guide: value?.guide !== false,
        guideLevel:
            value?.guide !== false
                ? Math.max(
                      0,
                      Math.min(1, Number.isFinite(value?.guideLevel) ? value.guideLevel : 0.18),
                  )
                : 0,
    };
}
export function moveReservation(queue, id, delta, neighborId) {
    const i = queue.findIndex((e) => e.id === id),
        j = i + delta;
    if (i < 0 || ![-1, 1].includes(delta) || j < 0 || j >= queue.length) return false;
    if (neighborId !== undefined && queue[j].id !== neighborId) return false;
    [queue[i], queue[j]] = [queue[j], queue[i]];
    return true;
}
export function sortedSongs(songs, order, library = songs) {
    const positions = new Map(library.map((s, i) => [s.id, i]));
    return [...songs].sort((a, b) =>
        order === 'new'
            ? (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0) ||
              (positions.get(b.id) || 0) - (positions.get(a.id) || 0)
            : String(a.titleReading || a.title).localeCompare(
                  String(b.titleReading || b.title),
                  'ja',
                  { numeric: true },
              ) || a.title.localeCompare(b.title, 'ja'),
    );
}
export function searchPresentation(keyboardOpen, query) {
    return {
        showLibrary: !keyboardOpen,
        showSide: keyboardOpen,
        sideTitle: query.trim() ? '検索結果' : 'おすすめ',
    };
}
export function captionFrame(cues, time) {
    const i = cues.findLastIndex((c) => c.start <= time),
        cue = cues[i];
    if (!cue || !cue.text) return { cue: null, opacity: 0 };
    const fade = Math.min(0.22, (cue.end - cue.start) / 3),
        next = cues[i + 1]?.start ?? Infinity,
        end = Math.min(cue.end + 0.22, next),
        fadeStart = Math.min(cue.end, end - fade);
    if (time >= end) return { cue: null, opacity: 0 };
    return {
        cue,
        opacity: Math.max(
            0,
            Math.min(1, (time - cue.start) / fade, (end - time) / Math.max(0.001, end - fadeStart)),
        ),
    };
}
export const KANA_ROWS = [
    'あかさたなはまやらわ',
    'いきしちにひみ　り　',
    'うくすつぬふむゆるを',
    'えけせてねへめ　れ　',
    'おこそとのほもよろん',
];
