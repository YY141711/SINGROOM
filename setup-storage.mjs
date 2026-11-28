// SPDX-License-Identifier: GPL-3.0-only
import fs from 'node:fs/promises';
import path from 'node:path';
import { userRootFor } from './data-store.mjs';

async function directoryBytes(directory) {
    let bytes = 0;
    let complete = true;
    async function visit(file) {
        try {
            const stat = await fs.lstat(file);
            if (stat.isSymbolicLink()) {
                complete = false;
                return;
            }
            if (stat.isDirectory()) {
                for (const name of await fs.readdir(file)) await visit(path.join(file, name));
            } else if (stat.isFile()) bytes += stat.size;
        } catch (error) {
            if (error.code !== 'ENOENT') complete = false;
        }
    }
    await visit(directory);
    return { bytes, complete };
}
export async function setupStorage(root) {
    const directories = [path.join(root, 'runtime/python'), path.join(userRootFor(root), 'models')];
    const measurements = await Promise.all(directories.map(directoryBytes));
    return {
        bytes: measurements.reduce((total, item) => total + item.bytes, 0),
        complete: measurements.every((item) => item.complete),
        scope: 'python-and-models',
        attribution: 'shared-environment',
    };
}
