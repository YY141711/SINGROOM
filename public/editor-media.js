// SPDX-License-Identifier: GPL-3.0-only
export function mediaName(reference) {
    if (!reference?.url) return '';
    if (reference.name || reference.sourceName) return reference.name || reference.sourceName;
    const value = reference.url.split('/').at(-1) || '登録済みファイル';
    try {
        return decodeURIComponent(value);
    } catch {
        return value;
    }
}
export function guideForSave(
    original,
    { remove = false, replacement = null, generated = null } = {},
) {
    if (remove) return null;
    if (replacement) return structuredClone(replacement);
    if (generated) return { type: 'file', url: generated, name: '生成したガイドボーカル' };
    return original?.guideVocal ? structuredClone(original.guideVocal) : null;
}
export function isLocalVideo(source) {
    return (
        source?.type === 'file' && /^\/(media|backgrounds)\/.*\.(mp4|webm)$/i.test(source.url || '')
    );
}
// Separation changes the audio source, never the chosen video. Only recover old
// references when the playback URL is explicitly the generated instrumental.
export function restoreSeparatedVideo(song) {
    const result = structuredClone(song);
    if (result.visual && result.visual.type !== 'same') return result;
    if (!result.instrumentalSource?.url || result.url !== result.instrumentalSource.url)
        return result;
    const video = [result.vocalAnalysisSource, result.analysisSource].find(isLocalVideo);
    if (video)
        result.visual = {
            type: 'file',
            url: video.url,
            name: mediaName(video),
            offset: result.visual?.offset || 0,
        };
    return result;
}
export function visualForPlayback(visual, originalSource, playbackSource) {
    if (
        visual.type === 'same' &&
        originalSource.url !== playbackSource.url &&
        isLocalVideo(originalSource)
    )
        return {
            type: 'file',
            url: originalSource.url,
            name: mediaName(originalSource),
            offset: visual.offset || 0,
        };
    return structuredClone(visual);
}
