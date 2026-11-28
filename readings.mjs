// SPDX-License-Identifier: GPL-3.0-only
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
const root = path.dirname(fileURLToPath(import.meta.url)),
    python = process.env.SINGROOM_PYTHON || path.join(root, 'runtime/python/python.exe');
const cache = new Map();
let queue = Promise.resolve();
function fallback(text) {
    const parts = [],
        add = (t) => {
            if (t) parts.push({ text: t, reading: '' });
        };
    let cursor = 0;
    for (const m of text.matchAll(/[|｜]([^|｜《\n]+)《([^》]+)》/g)) {
        add(text.slice(cursor, m.index));
        parts.push({ text: m[1], reading: m[2] });
        cursor = m.index + m[0].length;
    }
    add(text.slice(cursor));
    return {
        text: parts.map((p) => p.text).join(''),
        ruby: parts,
        reading: parts.map((p) => p.reading || p.text).join(''),
        readingAvailable: false,
    };
}
async function analyze(texts) {
    if (!fs.existsSync(python)) return texts.map(fallback);
    try {
        return await new Promise((resolve, reject) => {
            const child = spawn(python, [path.join(root, 'alignment/readings.py')], {
                windowsHide: true,
                env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
            });
            let output = '',
                failed = false;
            const fail = (e) => {
                if (failed) return;
                failed = true;
                clearTimeout(timer);
                child.kill();
                reject(e);
            };
            const timer = setTimeout(() => fail(Error('読み生成の時間を超えました')), 30000);
            child.on('error', fail);
            child.stdout.setEncoding('utf8');
            child.stdout.on('data', (c) => {
                output += c;
                if (output.length > 20e6) fail(Error('読み生成の結果が大きすぎます'));
            });
            child.stderr.resume();
            child.stdin.on('error', () => {});
            child.on('close', (code) => {
                clearTimeout(timer);
                if (failed) return;
                try {
                    if (code) throw Error('Sudachiは未導入です');
                    const result = JSON.parse(output);
                    if (!Array.isArray(result) || result.length !== texts.length)
                        throw Error('読み生成の結果が不正です');
                    resolve(result.map((value) => ({ ...value, readingAvailable: true })));
                } catch (e) {
                    reject(e);
                }
            });
            child.stdin.end(JSON.stringify(texts));
        });
    } catch {
        return texts.map(fallback);
    }
}
export async function rubies(values) {
    if (
        !Array.isArray(values) ||
        values.length > 1000 ||
        values.some((v) => typeof v !== 'string' || v.length > 5000)
    )
        throw Error('読みの入力が長すぎます');
    const texts = values.map((v) => String(v || ''));
    const missing = [...new Set(texts.filter((t) => !cache.has(t)))];
    const results = new Map();
    if (missing.length) {
        const task = queue.then(() => analyze(missing));
        queue = task.then(
            () => {},
            () => {},
        );
        const analyzed = await task;
        missing.forEach((text, i) => {
            results.set(text, analyzed[i]);
            if (analyzed[i].readingAvailable) {
                if (cache.size >= 1000) cache.delete(cache.keys().next().value);
                cache.set(text, analyzed[i]);
            }
        });
    }
    return texts.map((text) =>
        structuredClone(results.get(text) || cache.get(text) || fallback(text)),
    );
}
export async function ruby(text) {
    return (await rubies([String(text || '')]))[0];
}
export async function reading(text) {
    const result = await ruby(text);
    return result.reading.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96));
}
