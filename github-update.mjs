// SPDX-License-Identifier: GPL-3.0-only
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { newerVersion } from './update-package.mjs';
import { assertOfficialSignature } from './update-signature.mjs';

export const RELEASES = 'https://github.com/YY141711/SINGROOM/releases';
export const UPDATE_ASSET = 'singroom-windows-update.json';
export const UPDATE_LIMIT = 2 * 1024 ** 3;
export const UPDATE_VALIDITY_MS = 365 * 24 * 60 * 60 * 1000;
const redirects = new Set([
    'github.com',
    'release-assets.githubusercontent.com',
    'objects.githubusercontent.com',
    'github-releases.githubusercontent.com',
]);
const versionPattern = /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/;

async function releaseAsset(url, signal, fetcher) {
    for (let hop = 0; hop < 6; hop++) {
        const target = new URL(url);
        if (target.protocol !== 'https:' || target.port || target.username || target.password ||
            !redirects.has(target.hostname)) throw Error('更新の接続先を確認できませんでした。');
        const response = await fetcher(target, { redirect: 'manual', signal });
        if (![301, 302, 303, 307, 308].includes(response.status)) return response;
        await response.body?.cancel();
        const location = response.headers.get('location');
        if (!location) break;
        url = new URL(location, target);
    }
    throw Error('GitHub Releasesから更新ファイルを取得できませんでした。');
}

export function validateSignedUpdate(
    text,
    { key, now = Date.now(), arch = process.arch } = {},
) {
    const envelope = JSON.parse(text);
    if (typeof envelope?.payload !== 'string' || typeof envelope.signature !== 'string')
        throw Error('更新情報の形式が不正です。');
    const payload = Buffer.from(envelope.payload, 'base64');
    assertOfficialSignature(payload, envelope.signature, key);
    const data = JSON.parse(payload.toString('utf8'));
    if (data?.schema !== 1 || data.product !== 'YY141711/SINGROOM' ||
        data.platform !== 'win32' || data.arch !== arch || !versionPattern.test(data.version) ||
        !Number.isSafeInteger(data.size) || data.size < 1 || data.size > UPDATE_LIMIT ||
        !/^[a-f0-9]{64}$/.test(data.sha256) || typeof data.notes !== 'string' ||
        data.notes.length > 3000 || !Number.isSafeInteger(data.issuedAt) ||
        !Number.isSafeInteger(data.expiresAt) || data.issuedAt > now + 10 * 60 * 1000 ||
        data.expiresAt <= now || data.expiresAt <= data.issuedAt ||
        data.expiresAt - data.issuedAt > UPDATE_VALIDITY_MS)
        throw Error('更新情報の版、対応環境、または有効期限を確認できませんでした。');
    return data;
}

export async function checkGitHubUpdate(current, { fetcher = fetch, ...verification } = {}) {
    let response;
    try {
        response = await releaseAsset(
            RELEASES + '/latest/download/' + UPDATE_ASSET, AbortSignal.timeout(12000), fetcher,
        );
    } catch (error) {
        throw Error('GitHubに接続できませんでした。通信を確認してもう一度お試しください。', { cause: error });
    }
    if (!response.ok || !response.body) {
        await response.body?.cancel();
        throw Error('GitHubに公式の更新情報がありません。公開ページまたは手動ZIP更新をご確認ください。');
    }
    const chunks = [];
    let bytes = 0;
    for await (const chunk of Readable.fromWeb(response.body)) {
        bytes += chunk.length;
        if (bytes > 32768) throw Error('更新情報が大きすぎます。');
        chunks.push(chunk);
    }
    const data = validateSignedUpdate(Buffer.concat(chunks).toString('utf8'), verification);
    return newerVersion(data.version, current) ? data : null;
}

export async function downloadGitHubUpdate(data, file, onProgress, { fetcher = fetch } = {}) {
    const archive = 'SINGROOM-v' + data.version + '.zip';
    const signal = AbortSignal.timeout(10 * 60 * 1000);
    const response = await releaseAsset(RELEASES + '/download/v' + data.version + '/' + archive, signal, fetcher);
    if (!response.ok || !response.body) {
        await response.body?.cancel();
        throw Error('GitHubから更新ZIPを取得できませんでした。');
    }
    const length = response.headers.get('content-length');
    if (length !== null && Number(length) !== data.size) {
        await response.body.cancel();
        throw Error('更新ZIPのサイズが公式の更新情報と一致しません。');
    }
    const hash = createHash('sha256');
    let bytes = 0;
    await pipeline(Readable.fromWeb(response.body), new Transform({
        transform(chunk, _, callback) {
            bytes += chunk.length;
            if (bytes > data.size) return callback(Error('更新ZIPが指定サイズを超えました。'));
            hash.update(chunk);
            onProgress(bytes);
            callback(null, chunk);
        },
    }), fs.createWriteStream(file, { flags: 'wx' }), { signal });
    if (bytes !== data.size || hash.digest('hex') !== data.sha256)
        throw Error('更新ZIPの検証に失敗しました。もう一度取得してください。');
}
