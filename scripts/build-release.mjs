// SPDX-License-Identifier: GPL-3.0-only
import fs from 'node:fs';
import path from 'node:path';
import { createHash, sign } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { execFileSync } from 'node:child_process';
import yazl from 'yazl';
import { ROOT, sourceFiles, walk, audit, checkSecrets, auditArtifactNames } from './audit.mjs';
import { releaseManifestBytes } from '../update-signature.mjs';
import { releaseSigningKey } from './sign-update.mjs';
const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'))).version;
const output = path.resolve(process.env.SINGROOM_BUILD_OUTPUT || path.join(ROOT, '..'));
fs.mkdirSync(output, { recursive: true });
audit();
const sha = (b) => createHash('sha256').update(b).digest('hex');
const legal = walk(path.join(ROOT, 'legal')).map((f) =>
    path.relative(ROOT, f).replaceAll('\\', '/'),
);
const src = [...sourceFiles(), ...legal];
checkSecrets(ROOT, src);
async function zip(target, entries, source, portable = false) {
    if (fs.existsSync(target)) throw Error('Never overwrite a delivered artifact: ' + target);
    auditArtifactNames([...entries.keys()], { source, portable });
    const zip = new yazl.ZipFile();
    const done = pipeline(zip.outputStream, fs.createWriteStream(target, { flags: 'wx' }));
    for (const [rel, b] of [...entries].sort(([a], [b]) => a.localeCompare(b)))
        zip.addBuffer(b, rel);
    zip.end();
    await done;
    console.log(path.basename(target) + ' ' + fs.statSync(target).size + ' bytes');
}
await zip(
    path.join(output, 'SINGROOM-v' + version + '-source.zip'),
    new Map(src.map((rel) => ['SINGROOM/' + rel, fs.readFileSync(path.join(ROOT, rel))])),
    true,
);
if (!process.argv.includes('--source-only')) {
    const files = new Map();
    for (const rel of src) {
        if (
            rel === 'LICENSE' ||
            rel === '.gitignore' ||
            ['.editorconfig', '.prettierrc.json', 'pyproject.toml'].includes(rel) ||
            rel.startsWith('scripts/') ||
            rel.startsWith('tests/') ||
            rel.startsWith('docs/') ||
            rel.startsWith('packaging/') ||
            rel.startsWith('.github/') ||
            /^test.*\.mjs$/.test(rel) ||
            /\/test_[^/]+\.py$/.test(rel)
        )
            continue;
        const b = fs.readFileSync(path.join(ROOT, rel));
        files.set(
            'app/' + rel,
            rel.endsWith('.md')
                ? Buffer.from(
                      b
                          .toString('utf8')
                          .replaceAll('(legal/', '(public/legal/')
                          .replaceAll('[LICENSE](LICENSE)', '[LICENSE.md](LICENSE.md)'),
                  )
                : b,
        );
    }
    // Legal texts are placed under public for compatibility with the v2 updater allowlist.
    for (const rel of [...files.keys()])
        if (rel.startsWith('app/legal/')) {
            files.set('app/public/' + rel.slice(4), files.get(rel));
            files.delete(rel);
        }
    for (const file of walk(path.join(ROOT, 'node_modules'))) {
        const rel = path.relative(ROOT, file).replaceAll('\\', '/');
        if (
            /(?:^|\/)(?:test|tests|examples|\.bin)(?:\/|$)|\.(?:png|jpg|jpeg|gif|webp|map)$/.test(
                rel,
            )
        )
            continue;
        files.set('app/' + rel, fs.readFileSync(file));
    }
    const proof = JSON.parse(fs.readFileSync(path.join(ROOT, 'node-runtime-audit.json'))),
        node = fs.readFileSync(path.join(ROOT, 'runtime/node.exe'));
    if (
        sha(node) !== proof.sha256 ||
        proof.status !== 'verified-official-file' ||
        sha(fs.readFileSync(path.join(ROOT, 'runtime/LICENSE.txt'))) !== proof.licenseSha256
    )
        throw Error('Bundled Node provenance/hash/license is not verified');
    files.set('app/runtime/node.exe', node);
    files.set('app/runtime/LICENSE.txt', fs.readFileSync(path.join(ROOT, 'runtime/LICENSE.txt')));
    files.set(
        'app/node-runtime-audit.json',
        fs.readFileSync(path.join(ROOT, 'node-runtime-audit.json')),
    );
    const desktop = path.join(output, 'desktop-build');
    fs.mkdirSync(desktop, { recursive: true });
    const icon = path.join(desktop, 'SINGROOM.ico');
    const launcher = path.join(desktop, 'SINGROOM.exe');
    execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
        path.join(ROOT, 'packaging/make-icon.ps1'), icon], { stdio: 'inherit' });
    const csc = path.join(process.env.WINDIR, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
    execFileSync(csc, ['/nologo', '/target:winexe', '/win32icon:' + icon, '/out:' + launcher,
        '/r:System.Windows.Forms.dll', '/r:System.Drawing.dll', path.join(ROOT, 'packaging/Desktop.cs')], { stdio: 'inherit' });
    files.set('app/desktop-launcher.json', Buffer.from(JSON.stringify({
        image: fs.readFileSync(launcher).toString('base64'),
    })));
    files.set(
        'start.cmd',
        Buffer.from(
            '@echo off\r\nrem SPDX-License-Identifier: GPL-3.0-only\r\nif not exist "%~dp0SINGROOM.exe" "%~dp0app\\runtime\\node.exe" "%~dp0app\\desktop-bootstrap.mjs"\r\nif not exist "%~dp0SINGROOM.exe" (\r\n echo Extract the entire ZIP before starting SINGROOM.\r\n pause\r\n exit /b 1\r\n)\r\nstart "" "%~dp0SINGROOM.exe"\r\nexit /b\r\n',
        ),
    );
    files.set(
        'README.md',
        Buffer.from(
            '# SINGROOM v' +
                version +
                '\n\n新規導入はセットアップまたはポータブル版を使い、SINGROOM.exeを開いてください。更新はスタジオ設定の「アップデート」から行います。\n\n本体 GPL-3.0-only。詳しい説明・利用条件は app/README.md、完全なライセンス本文は app/LICENSE.md をご覧ください。第三者の楽曲・歌詞・採点データ、AI環境・重みは同梱しません。\n\n対応する完全なソースは同時配布の SINGROOM-v' +
                version +
                '-source.zip です。配布者は両方を同じダウンロード場所に公開してください。\n',
        ),
    );
    const manifest = {
        format: 'SINGROOM-RELEASE',
        schema: 1,
        version,
        files: [...files]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([rel, b]) => ({ path: rel, size: b.length, sha256: sha(b) })),
    };
    if (process.env.SINGROOM_SIGN_RELEASE === '1')
        manifest.signature = sign(null, releaseManifestBytes(manifest), releaseSigningKey()).toString('base64');
    files.set('app/release.json', Buffer.from(JSON.stringify(manifest, null, 2)));
    await zip(
        path.join(output, 'SINGROOM-v' + version + '.zip'),
        new Map([...files].map(([rel, b]) => ['SINGROOM/' + rel, b])),
        false,
    );
    const portable = new Map(files);
    portable.delete('start.cmd');
    portable.set('SINGROOM.exe', fs.readFileSync(launcher));
    const portableManifest = { ...manifest, files: manifest.files.filter(entry => entry.path !== 'start.cmd') };
    if (process.env.SINGROOM_SIGN_RELEASE === '1')
        portableManifest.signature = sign(null, releaseManifestBytes(portableManifest), releaseSigningKey()).toString('base64');
    portable.set('app/release.json', Buffer.from(JSON.stringify(portableManifest, null, 2)));
    await zip(path.join(output, 'SINGROOM-v' + version + '-Windows-x64-Portable.zip'),
        new Map([...portable].map(([rel, bytes]) => ['SINGROOM/' + rel, bytes])), false, true);
    if (process.env.SINGROOM_INNO_COMPILER) {
        const payload = path.join(desktop, 'payload');
        for (const [name, bytes] of files) {
            const target = path.join(payload, name);
            fs.mkdirSync(path.dirname(target), { recursive: true });
            fs.writeFileSync(target, bytes);
        }
        fs.copyFileSync(launcher, path.join(payload, 'SINGROOM.exe'));
        execFileSync(process.env.SINGROOM_INNO_COMPILER, [
            '/DVersion=' + version, '/DDesktopIcon=' + icon, '/DOutput=' + output,
            '/DPayload=' + payload, path.join(ROOT, 'packaging/SINGROOM.iss'),
        ], { stdio: 'inherit' });
    }
}
