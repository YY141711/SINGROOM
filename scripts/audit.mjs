// SPDX-License-Identifier: GPL-3.0-only
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const allowedLicense = new Set([
    'MIT',
    'ISC',
    'BSD-2-Clause',
    'BSD-3-Clause',
    'Apache-2.0',
    '0BSD',
]);
export function walk(dir) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const file = path.join(dir, e.name);
        if (e.isSymbolicLink()) throw Error('Symbolic link excluded: ' + file);
        return e.isDirectory() ? walk(file) : [file];
    });
}
export function sourceFiles(root = ROOT) {
    const jsonFiles = new Set([
        'package.json',
        'package-lock.json',
        'dependency-audit.json',
        'asset-inventory.json',
        'node-runtime-audit.json',
    ]);
    const files = fs
        .readdirSync(root, { withFileTypes: true })
        .filter(
            (e) =>
                e.isFile() &&
                (/\.(mjs|md|cmd|ps1|vbs)$/.test(e.name) ||
                    [
                        'LICENSE',
                        '.gitignore',
                        '.editorconfig',
                        '.prettierrc.json',
                        'pyproject.toml',
                    ].includes(e.name) ||
                    jsonFiles.has(e.name)),
        )
        .map((e) => e.name);
    for (const dir of ['public', 'alignment', 'scripts', 'tests', 'docs', 'packaging', '.github'])
        if (fs.existsSync(path.join(root, dir)))
            for (const f of walk(path.join(root, dir))) {
                const rel = path.relative(root, f).replaceAll('\\', '/');
                if (/__pycache__|\.pyc$/.test(rel)) continue;
                const ext = path.extname(f);
                if (
                    ![
                        '.js',
                        '.mjs',
                        '.css',
                        '.html',
                        '.svg',
                        '.py',
                        '.txt',
                        '.json',
                        '.yml',
                        '.md',
                        '.ps1',
                        '.cs',
                        '.iss',
                    ].includes(ext)
                )
                    throw Error('Unexpected source asset: ' + rel);
                if (ext === '.txt' && !path.basename(f).startsWith('requirements'))
                    throw Error('Unexpected text asset: ' + rel);
                files.push(rel);
            }
    return files.sort();
}
const privateKey = new RegExp('-----BEGIN ' + '(?:RSA |EC |OPENSSH )?PRIVATE KEY-----');
const secrets = [
    privateKey,
    /\bgh[pousr]_[A-Za-z0-9]{30,}\b/,
    /\bgithub_pat_[A-Za-z0-9_]{40,}\b/,
    /\bAKIA[0-9A-Z]{16}\b/,
    /\bAIza[0-9A-Za-z_-]{35}\b/,
    /\bsk-[A-Za-z0-9_-]{40,}\b/,
];
export function checkSecrets(root, files) {
    for (const rel of files) {
        if (/node_modules|runtime/.test(rel)) continue;
        const text = fs.readFileSync(path.join(root, rel), 'utf8');
        for (const [i, line] of text.split('\n').entries())
            if (secrets.some((re) => re.test(line)))
                throw Error(`Potential secret: ${rel}:${i + 1} (value withheld)`);
    }
}
export function audit(root = ROOT) {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(pkg.version)) {
        throw Error('Release version must be MAJOR.MINOR.PATCH without a v prefix');
    }
    for (const name of fs.readdirSync(path.join(root, 'legal'))) {
        if (/\.txt\.txt$/i.test(name)) throw Error('Duplicate text extension: ' + name);
    }
    const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'))),
        notices = JSON.parse(fs.readFileSync(path.join(root, 'dependency-audit.json')));
    if (lock.version !== pkg.version || lock.packages[''].version !== pkg.version) {
        throw Error('Package and lockfile versions must match');
    }
    const changelog = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');
    if (!changelog.split(/\r?\n/).includes('## v' + pkg.version)) {
        throw Error('Current release entry is missing from CHANGELOG.md');
    }
    if (lock.packages[''].license !== 'GPL-3.0-only') throw Error('Root license mismatch');
    let count = 0;
    for (const [rel, p] of Object.entries(lock.packages)) {
        if (!rel) continue;
        if (!allowedLicense.has(p.license))
            throw Error('Human review required for dependency: ' + rel + ' / ' + p.license);
        const row = notices.npm.find(
            (n) => n.path === rel && n.version === p.version && n.license === p.license,
        );
        if (!row?.licenseFiles?.length || !row.licenseChecks?.length)
            throw Error('Missing reviewed license: ' + rel);
        for (const f of row.licenseFiles)
            if (!fs.existsSync(path.join(root, 'legal', f)))
                throw Error('Missing notice text: ' + f);
        for (const c of row.licenseChecks) {
            const b = fs.readFileSync(path.join(root, rel, c.sourceFile));
            if (createHash('sha256').update(b).digest('hex') !== c.sha256)
                throw Error('Dependency license changed; human review required: ' + rel);
        }
        count++;
    }
    const files = sourceFiles(root);
    checkSecrets(root, files);
    for (const rel of files)
        if (
            /\.(m?js|py|css|html|ps1|cmd|vbs)$/.test(rel) &&
            !fs
                .readFileSync(path.join(root, rel), 'utf8')
                .slice(0, 500)
                .includes('SPDX-License-Identifier: GPL-3.0-only')
        )
            throw Error('Missing project SPDX: ' + rel);
    for (const name of ['providers.mjs', 'public/youtube-audio.js'])
        if (fs.existsSync(path.join(root, name)))
            throw Error('Removed downloader remains: ' + name);
    if (!fs.readFileSync(path.join(root, 'LICENSE'), 'utf8').includes('GNU GENERAL PUBLIC LICENSE'))
        throw Error('Full GPL license missing');
    return {
        sourceFiles: files.length,
        dependencies: count,
        secretPatterns: secrets.length,
        limits: 'No Git history or global code similarity comparison; model/optional runtime reviews are separate.',
    };
}
export function auditArtifactNames(names, { source = false, portable = false } = {}) {
    for (const rel of names) {
        if (
            /(?:^|\/)(?:UserData|Songs|data|media|models|cache|downloads|backgrounds|standby-videos|work)(?:\/|$)/i.test(
                rel,
            ) ||
            /(?:^|\/)\.env(?:\.|$)|\.log$|\.pem$|\.key$/i.test(rel)
        )
            throw Error('Private artifact path: ' + rel);
        if (
            /\.(?:wav|mp3|m4a|mp4|webm|ogg|mid|midi|ust|ustx|lrc|srt|ass|pt|pth|bin|safetensors|woff2?|ttf|dll|pyd)$/i.test(
                rel,
            )
        )
            throw Error('Content/native asset excluded: ' + rel);
        if (/\.exe$/i.test(rel) && (source || (!rel.endsWith('/app/runtime/node.exe') &&
            !(portable && rel === 'SINGROOM/SINGROOM.exe'))))
            throw Error('Unexpected executable: ' + rel);
    }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
    console.log(JSON.stringify(audit(), null, 2));
