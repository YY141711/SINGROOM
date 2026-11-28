// SPDX-License-Identifier: GPL-3.0-only
import fs from 'node:fs';
import path from 'node:path';
export function localFile(root, url, { background = false } = {}) {
    if (
        typeof url !== 'string' ||
        !new RegExp('^/(media' + (background ? '|backgrounds|standby-videos' : '') + ')/').test(
            url,
        ) ||
        url.includes('\\') ||
        url.includes('\0')
    )
        throw Error('ローカル素材を指定してください。URL取得は廃止しました');
    const base = fs.realpathSync(root),
        target = path.resolve(base, '.' + decodeURIComponent(url)),
        allowed = (background ? ['media', 'backgrounds', 'standby-videos'] : ['media']).map(
            (name) => path.join(base, name) + path.sep,
        );
    if (
        !allowed.some((dir) => target.startsWith(dir)) ||
        !fs.existsSync(target) ||
        !allowed.some((dir) => fs.realpathSync(target).startsWith(dir)) ||
        !fs.statSync(target).isFile()
    )
        throw Error('ローカル素材が見つからないか参照先が無効です');
    return target;
}
export function validateLocalSong(song, root) {
    if (song.type !== 'file') throw Error('URLの曲はローカル音源を指定し直してください');
    localFile(root, song.url);
    for (const url of [
        song.pitchAnalysis?.url,
        ...(song.pitchAnalysis?.curves || []).map((c) => c.url),
    ].filter(Boolean)) {
        if (!/^\/media\/pitch-[a-f0-9]{24}(?:-original)?\.json$/.test(url))
            throw Error('音高解析データの参照が不正です');
        localFile(root, url);
    }
    for (const notes of [song.notes, song.melodyOriginal])
        if (
            notes !== undefined &&
            (!Array.isArray(notes) ||
                notes.length > 100000 ||
                notes.some(
                    (n) =>
                        !n ||
                        !Number.isFinite(n.start) ||
                        !Number.isFinite(n.end) ||
                        n.start < 0 ||
                        n.end <= n.start ||
                        n.end > 86400 ||
                        !Number.isFinite(n.midi) ||
                        n.midi < 0 ||
                        n.midi > 127,
                ))
        )
            throw Error('採点・復元音符の時刻・音高が不正です');
    for (const key of [
        'visual',
        'analysisSource',
        'vocalAnalysisSource',
        'instrumentalSource',
        'guideVocal',
        'scoreSource',
    ]) {
        const s = song[key];
        if (!s) continue;
        if (key === 'visual' && ['same', 'background'].includes(s.type)) continue;
        if (key === 'scoreSource' && s.generated && !s.url) continue;
        if (s.type && s.type !== 'file')
            throw Error('映像・解析音源もローカルファイルを指定してください');
        localFile(root, s.url, { background: key === 'visual' });
    }
    return song;
}
