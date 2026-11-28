// SPDX-License-Identifier: GPL-3.0-only
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
export function assetDestination(root, kind, category, name) {
    const ext = path.extname(name || '').toLowerCase();
    if (!['.mp4', '.webm'].includes(ext)) throw Error('素材にはMP4またはWebMを選んでください');
    if (!['background', 'standby'].includes(kind)) throw Error('素材の種類が不正です');
    const base = path.join(root, kind === 'background' ? 'backgrounds' : 'standby-videos');
    let dir = base;
    if (kind === 'background') {
        if (
            !category ||
            category.length > 100 ||
            /[\\/\x00-\x1f]/.test(category) ||
            category === '.' ||
            category === '..'
        )
            throw Error('カテゴリーが不正です');
        dir = path.join(base, category);
        if (!fs.existsSync(dir)) throw Error('カテゴリーが見つかりません');
    }
    const real = fs.realpathSync(dir),
        realBase = fs.realpathSync(base);
    if (real !== realBase && !real.startsWith(realBase + path.sep))
        throw Error('素材フォルダ外には保存できません');
    const filename =
        randomUUID() +
        '-' +
        path
            .basename(name)
            .replace(/[^\p{L}\p{N}._ -]/gu, '_')
            .slice(-100);
    return {
        file: path.join(real, filename),
        url:
            (kind === 'background'
                ? '/backgrounds/' + encodeURIComponent(category)
                : '/standby-videos') +
            '/' +
            encodeURIComponent(filename),
    };
}
export async function assetRoute(req, res, u, root) {
    if (!u.pathname.startsWith('/api/assets')) return false;
    const send = (d) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(d));
    };
    if (req.method === 'GET' && u.pathname === '/api/assets') {
        const base = path.join(root, 'backgrounds');
        const categories = fs
            .readdirSync(base, { withFileTypes: true })
            .filter((e) => e.isDirectory() && !e.isSymbolicLink())
            .map((e) => ({
                name: e.name,
                count: fs
                    .readdirSync(path.join(base, e.name))
                    .filter((n) => /\.(mp4|webm)$/i.test(n)).length,
            }));
        send({
            categories,
            standby: fs
                .readdirSync(path.join(root, 'standby-videos'))
                .filter((n) => /\.(mp4|webm)$/i.test(n)).length,
        });
        return true;
    }
    if (req.method === 'POST' && u.pathname === '/api/assets/upload') {
        const target = assetDestination(
            root,
            u.searchParams.get('kind'),
            u.searchParams.get('category'),
            u.searchParams.get('name'),
        );
        let size = 0;
        const limiter = new Transform({
            transform(c, _, cb) {
                size += c.length;
                cb(size > 2 * 1024 ** 3 ? Error('素材は1本2GBまでです') : null, c);
            },
        });
        try {
            await pipeline(req, limiter, fs.createWriteStream(target.file, { flags: 'wx' }));
            if (!size) throw Error('空の動画は追加できません');
        } catch (e) {
            fs.rmSync(target.file, { force: true });
            throw e;
        }
        send({ url: target.url });
        return true;
    }
    throw Error('対応していない素材操作です');
}
