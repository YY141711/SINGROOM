// SPDX-License-Identifier: GPL-3.0-only
import { execFileSync } from 'node:child_process';
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RELEASES, UPDATE_ASSET, UPDATE_VALIDITY_MS } from '../github-update.mjs';
import { hashFile } from '../update-package.mjs';
import { OFFICIAL_UPDATE_KEY } from '../update-signature.mjs';

const keyScript = fileURLToPath(new URL('./update-signing.ps1', import.meta.url));
function protectedKey(mode, input) {
    return execFileSync('powershell.exe', [
        '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', keyScript, mode,
    ], { input, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
}

export function releaseSigningKey() {
    let privateKey;
    try {
        const encoded = protectedKey('Unprotect');
        const bytes = Buffer.from(encoded.toString('ascii'), 'base64');
        encoded.fill(0);
        try {
            privateKey = createPrivateKey({ key: bytes, format: 'der', type: 'pkcs8' });
        } finally {
            bytes.fill(0);
        }
    } catch {
        throw Error('Could not unlock the local SINGROOM release key.');
    }
    if (createPublicKey(privateKey).export({ type: 'spki', format: 'pem' }) !== OFFICIAL_UPDATE_KEY)
        throw Error('The release key does not match the installed trust anchor.');
    return privateKey;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const [action, output] = process.argv.slice(2);
    if (action === '--initialize') {
        const { publicKey, privateKey } = generateKeyPairSync('ed25519');
        const bytes = privateKey.export({ type: 'pkcs8', format: 'der' });
        try {
            protectedKey('Protect', bytes.toString('base64'));
        } catch {
            throw Error('Unable to create the local release key. Existing keys are never overwritten.');
        } finally {
            bytes.fill(0);
        }
        process.stdout.write(publicKey.export({ type: 'spki', format: 'pem' }));
    } else if (action === '--sign' && output) {
        const root = fileURLToPath(new URL('../', import.meta.url));
        const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'))).version;
        const archive = path.join(output, 'SINGROOM-v' + version + '.zip');
        const start = '## v' + version + '\n';
        const changelog = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8').replaceAll('\r\n', '\n');
        if (!changelog.includes(start)) throw Error('Current changelog section is missing.');
        const notes = changelog.split(start)[1].split('\n## ')[0].trim().slice(0, 3000);
        const issuedAt = Date.now();
        const payload = Buffer.from(JSON.stringify({
            schema: 1, product: 'YY141711/SINGROOM', platform: 'win32', arch: 'x64', version,
            size: fs.statSync(archive).size, sha256: await hashFile(archive), notes,
            issuedAt, expiresAt: issuedAt + UPDATE_VALIDITY_MS,
        }));
        const signature = sign(null, payload, releaseSigningKey()).toString('base64');
        fs.writeFileSync(path.join(output, UPDATE_ASSET), JSON.stringify({
            payload: payload.toString('base64'), signature,
        }) + '\n', { flag: 'wx' });
        console.log(RELEASES + '/tag/v' + version);
    } else {
        throw Error('Use --initialize once, or --sign <release-output>.');
    }
}
