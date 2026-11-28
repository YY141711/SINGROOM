// SPDX-License-Identifier: GPL-3.0-only
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, sourceFiles } from './audit.mjs';

const [formatterPath, mode] = process.argv.slice(2);
if (!formatterPath || !['--check', '--write'].includes(mode)) {
    throw Error('Usage: node scripts/format-source.mjs <prettier/index.mjs> --check|--write');
}
const prettier = await import(pathToFileURL(path.resolve(formatterPath)).href);
const options = JSON.parse(fs.readFileSync(path.join(ROOT, '.prettierrc.json'), 'utf8'));
const files = sourceFiles().filter((file) => /\.(m?js|css|html|json|yml)$/.test(file));
let changed = 0;
for (const file of files) {
    const target = path.join(ROOT, file);
    const before = fs.readFileSync(target, 'utf8');
    const after = await prettier.format(before, { ...options, filepath: target });
    if (before === after) continue;
    changed++;
    if (mode === '--write') fs.writeFileSync(target, after);
    else console.error(file);
}
console.log(
    `${files.length} files checked, ${changed} ${mode === '--write' ? 'formatted' : 'unformatted'}`,
);
if (mode === '--check' && changed) process.exitCode = 1;
