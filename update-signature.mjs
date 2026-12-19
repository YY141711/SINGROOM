// SPDX-License-Identifier: GPL-3.0-only
import { verify } from 'node:crypto';

// The installed release is the trust anchor. Network responses cannot replace it.
export const OFFICIAL_UPDATE_KEY =
    '-----BEGIN PUBLIC KEY-----\n' +
    'MCowBQYDK2VwAyEA/5m5tQ1YAVxDtj2uVydlRk1WoaQzkRfQUI9kV5lWXnc=\n' +
    '-----END PUBLIC KEY-----\n';

export function releaseManifestBytes({ format, schema, version, files }) {
    return Buffer.from(JSON.stringify({ format, schema, version, files }));
}

export function assertOfficialSignature(bytes, encoded, key = OFFICIAL_UPDATE_KEY) {
    const signature = Buffer.from(typeof encoded === 'string' ? encoded : '', 'base64');
    if (!key || signature.length !== 64 || !verify(null, bytes, key, signature))
        throw Error('SINGROOM公式の更新情報として署名を確認できませんでした。');
}
