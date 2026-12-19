// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { checkGitHubUpdate, downloadGitHubUpdate, validateSignedUpdate, UPDATE_ASSET } from '../github-update.mjs';
import { assertOfficialSignature, releaseManifestBytes } from '../update-signature.mjs';

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const now = 18e11;
const archive = Buffer.from('synthetic verified update ZIP');
const data = {
    schema: 1, product: 'YY141711/SINGROOM', platform: 'win32', arch: 'x64',
    version: '3.19.0', size: archive.length, notes: '更新のテスト',
    sha256: createHash('sha256').update(archive).digest('hex'), issuedAt: now, expiresAt: now + 60000,
};
const options = { key: publicKey, now, arch: 'x64' };
function envelope(info = data) {
    const payload = Buffer.from(JSON.stringify(info));
    return { payload: payload.toString('base64'), signature: sign(null, payload, privateKey).toString('base64') };
}

test('GitHub updater uses the fixed repository, follows the asset host, and offers only a newer stable release', async () => {
    const fetcher = async url => {
        if (url.host === 'github.com') {
            assert.equal(url.pathname, '/YY141711/SINGROOM/releases/latest/download/' + UPDATE_ASSET);
            return Response.redirect('https://release-assets.githubusercontent.com/fixture');
        }
        assert.equal(url.host, 'release-assets.githubusercontent.com');
        return Response.json(envelope());
    };
    assert.deepEqual(await checkGitHubUpdate('3.18.0', { ...options, fetcher }), data);
    assert.equal(await checkGitHubUpdate('3.19.0', { ...options, fetcher }), null);
    await assert.rejects(checkGitHubUpdate('3.18.0', {
        ...options,
        fetcher: async () => Response.redirect('https://untrusted.invalid/fixture'),
    }), /GitHub/);
});

test('Update metadata rejects changed signatures, expiry, wrong architecture and invalid versions', () => {
    assert.deepEqual(validateSignedUpdate(JSON.stringify(envelope()), options), data);
    const changed = { ...envelope(), payload: envelope({ ...data, notes: 'changed' }).payload };
    assert.throws(() => validateSignedUpdate(JSON.stringify(changed), options), /署名/);
    for (const change of [
        { expiresAt: now - 1 }, { issuedAt: now + 650000 }, { arch: 'arm64' },
        { version: '3.19.0-rc.1' }, { size: 1e10 }, { product: 'different' },
    ]) {
        assert.throws(() => validateSignedUpdate(JSON.stringify(envelope({ ...data, ...change })), options),
            /更新情報/);
    }
});

test('GitHub download streams the expected bytes and rejects a same-size replacement or oversize transfer', async t => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'singroom-signed-update-'));
    for (const [name, bytes] of [
        ['valid', archive], ['changed', Buffer.alloc(archive.length)], ['large', Buffer.alloc(archive.length + 1)],
    ]) {
        const file = path.join(dir, name);
        t.after(async () => fs.rm(file, { force: true }));
        const fetcher = async url => {
            assert.equal(url.pathname, '/YY141711/SINGROOM/releases/download/v3.19.0/SINGROOM-v3.19.0.zip');
            return new Response(bytes);
        };
        const progress = [];
        const copy = downloadGitHubUpdate(data, file, value => progress.push(value), { fetcher });
        if (name !== 'valid') await assert.rejects(copy, /更新ZIP/);
        else {
            await copy;
            assert.deepEqual(await fs.readFile(file), archive);
            assert.equal(progress.at(-1), archive.length);
        }
    }
});

test('Manual release manifest signature binds every filename and hash to its version', () => {
    const manifest = { format: 'SINGROOM-RELEASE', schema: 1, version: '3.19.0',
        files: [{ path: 'app/server.mjs', size: 1, sha256: 'b'.repeat(64) }] };
    const signature = sign(null, releaseManifestBytes(manifest), privateKey).toString('base64');
    assert.doesNotThrow(() => assertOfficialSignature(releaseManifestBytes(manifest), signature, publicKey));
    manifest.files[0].sha256 = 'c'.repeat(64);
    assert.throws(() => assertOfficialSignature(releaseManifestBytes(manifest), signature, publicKey), /署名/);
});
