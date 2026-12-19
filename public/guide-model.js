// SPDX-License-Identifier: GPL-3.0-only
export function guideAvailability(song, phase) {
    const active = ['preparing', 'intro', 'playing'].includes(phase);
    return {
        vocal: active && Boolean(song?.guideVocal?.url),
        melody: active && Boolean(song?.notes?.length),
    };
}
export function initialMelodyVolume(song, options = {}, settings = {}, prefersMelody = false) {
    if (prefersMelody && song?.notes?.length)
        return Math.max(0, Math.min(1, settings.melodyVolume ?? 0.18));
    if (options.guide === false) return 0;
    return Math.max(
        0,
        Math.min(
            1,
            settings.melodyVolume ?? (song?.guideVocal?.url ? 0 : (options.guideLevel ?? 0.18)),
        ),
    );
}
