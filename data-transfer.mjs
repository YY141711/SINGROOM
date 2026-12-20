// SPDX-License-Identifier: GPL-3.0-only
import fs from 'node:fs/promises';
import path from 'node:path';
import { createWriteStream } from 'node:fs';
import { constants } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import yazl from 'yazl';
import { userRootFor } from './data-store.mjs';
import { extractZip } from './update-package.mjs';

const app = path.dirname(fileURLToPath(import.meta.url));
const data = userRootFor(app);
const [mode, name] = process.argv.slice(2);
const ignored = /^(cache|models|browser\.json|browser-profile(?:-.+)?|update-result\.json|\.singroom-update)$/i;
const executable = /\.(exe|dll|ps1|cmd|bat|vbs|js|mjs|lnk|pt|pth|ckpt|pickle)$/i;

async function add(zip, directory, prefix) {
    for (const e of await fs.readdir(directory, { withFileTypes: true })) {
        if (ignored.test(e.name) || executable.test(e.name)) continue;
        if (e.isSymbolicLink()) throw Error('UserData contains a linked file.');
        const source = path.join(directory, e.name);
        const relative = prefix + '/' + e.name;
        if (e.isDirectory()) await add(zip, source, relative);
        else if (e.isFile()) zip.addFile(source, relative);
    }
}
if (!name || !['export', 'import'].includes(mode)) throw Error('Choose a transfer ZIP.');
const archive = path.resolve(name);
const relative = path.relative(data, archive);
if (!relative || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative)))
    throw Error('Save the transfer ZIP outside UserData.');
if (mode === 'export') {
    const zip = new yazl.ZipFile();
    zip.addBuffer(Buffer.from('SINGROOM-USERDATA-1'), 'transfer.txt');
    zip.addEmptyDirectory('UserData/');
    await add(zip, data, 'UserData');
    const temp = archive + '.' + randomUUID() + '.tmp';
    try {
        const written = pipeline(zip.outputStream, createWriteStream(temp, { flags: 'wx' }));
        zip.end();
        await written;
        try { await fs.link(temp, archive); }
        catch (error) {
            if (!['EPERM', 'ENOTSUP', 'ENOSYS'].includes(error.code)) throw error;
            await fs.copyFile(temp, archive, constants.COPYFILE_EXCL);
        }
    } finally {
        await fs.rm(temp, { force: true });
    }
} else {
    const stage = data + '-import-' + randomUUID();
    const backup = data + '-before-import-' + randomUUID();
    try {
        await extractZip(archive, stage, {
            maxBytes: 64 * 1024 ** 3,
            accept: entry => entry === 'transfer.txt' || entry === 'UserData' ||
                (entry.startsWith('UserData/') && !entry.split('/').some(part => ignored.test(part) || executable.test(part))),
        });
        if ((await fs.readFile(path.join(stage, 'transfer.txt'), 'utf8')) !== 'SINGROOM-USERDATA-1')
            throw Error('Unknown transfer format.');
        const incoming = path.join(stage, 'UserData');
        if (!(await fs.stat(incoming)).isDirectory()) throw Error('UserData is missing.');
        let moved = false;
        try {
            await fs.rename(data, backup);
            moved = true;
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
        }
        try { await fs.rename(incoming, data); }
        catch (error) {
            if (moved) await fs.rename(backup, data);
            throw error;
        }
    } finally {
        await fs.rm(stage, { recursive: true, force: true });
    }
}
