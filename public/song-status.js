import { t as uiText } from './i18n.js';
// SPDX-License-Identifier: GPL-3.0-only
export function needsLocalEdit(song) {
    return song.type !== 'file' || !/^\/media\//.test(song.url || '');
}
export function songStatus(song, backgrounds = []) {
    return [
        ...(needsLocalEdit(song)
            ? [{ label: uiText('song-status.07b4e63d0550'), warning: true }]
            : []),
        ...(song.cues?.length && song.lyricMode !== 'off'
            ? [{ label: uiText('song-status.976dfa0cffbf') }]
            : []),
        ...(song.notes?.length ? [{ label: uiText('song-status.41deba902ed0') }] : []),
        ...((song.visual?.type === 'file' &&
            /^\/(media|backgrounds)\//.test(song.visual.url || '')) ||
        (song.visual?.type !== 'background' && /^\/media\/.*\.(mp4|webm)$/i.test(song.url || '')) ||
        backgrounds.some((b) => b.category === song.category)
            ? [{ label: uiText('song-status.9898442deabe') }]
            : []),
    ];
}
