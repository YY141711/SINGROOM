// SPDX-License-Identifier: GPL-3.0-only
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import QRCode from 'qrcode';
const clients = new Map();
let lastState = null;
export const currentRoomState = () => lastState?.state || null;
export function localRequest(req) {
    return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
}
export function privateAddress(ip) {
    const p = ip.split('.').map(Number);
    return (
        p.length === 4 &&
        p.every((n) => Number.isInteger(n) && n >= 0 && n <= 255) &&
        (p[0] === 10 ||
            p[0] === 127 ||
            (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
            (p[0] === 192 && p[1] === 168) ||
            (p[0] === 169 && p[1] === 254) ||
            (p[0] === 100 && p[1] >= 64 && p[1] <= 127))
    );
}
export function addresses() {
    return Object.values(os.networkInterfaces())
        .flat()
        .filter((x) => x.family === 'IPv4' && !x.internal)
        .map((x) => x.address);
}
export function roomService(root, port) {
    const file = path.join(root, 'data/room-token.txt');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (!fs.existsSync(file)) fs.writeFileSync(file, randomBytes(24).toString('hex'));
    let token = fs.readFileSync(file, 'utf8').trim();
    const matches = (value) =>
        typeof value === 'string' &&
        Buffer.byteLength(value) === Buffer.byteLength(token) &&
        timingSafeEqual(Buffer.from(value), Buffer.from(token));
    return {
        authorize(req) {
            return (
                localRequest(req) ||
                matches(
                    (req.headers.cookie || '')
                        .split(';')
                        .map((v) => v.trim())
                        .find((v) => v.startsWith('singroom='))
                        ?.slice(9),
                )
            );
        },
        async route(req, res, u) {
            if (u.pathname === '/api/pair' && req.method === 'POST') {
                let raw = '';
                for await (const c of req) {
                    raw += c;
                    if (raw.length > 1024) throw Error('Invalid pair request');
                }
                const d = JSON.parse(raw);
                if (!matches(d.token))
                    throw Error('接続コードが無効です。主画面のQRを読み直してください');
                res.writeHead(200, {
                    'Content-Type': 'application/json',
                    'Set-Cookie': 'singroom=' + token + '; HttpOnly; SameSite=Strict; Path=/',
                });
                res.end('{"ok":true}');
                return true;
            }
            if (u.pathname === '/api/room' && req.method === 'GET') {
                if (!localRequest(req)) throw Error('QRの表示は起動したPCで操作してください');
                const links = await Promise.all(
                    addresses()
                        .sort((a, b) => Number(!privateAddress(a)) - Number(!privateAddress(b)))
                        .map(async (ip) => {
                            const url = 'http://' + ip + ':' + port + '/?touch=1#pair=' + token;
                            return {
                                ip,
                                global: !privateAddress(ip),
                                url,
                                qr: await QRCode.toDataURL(url, { width: 320, margin: 2 }),
                            };
                        }),
                );
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ links }));
                return true;
            }
            if (u.pathname === '/api/events' && req.method === 'GET') {
                const id = u.searchParams.get('client');
                if (!/^[\w-]{1,80}$/.test(id || '')) throw Error('Invalid client');
                clients.get(id)?.end();
                res.writeHead(200, {
                    'Content-Type': 'text/event-stream',
                    'Cache-Control': 'no-cache',
                    Connection: 'keep-alive',
                });
                res.write(': connected\n\n');
                clients.set(id, res);
                if (lastState) res.write('data: ' + JSON.stringify(lastState) + '\n\n');
                const timer = setInterval(() => res.write(': ping\n\n'), 15000);
                req.on('close', () => {
                    clearInterval(timer);
                    if (clients.get(id) === res) clients.delete(id);
                });
                return true;
            }
            if (u.pathname === '/api/events' && req.method === 'POST') {
                let raw = '';
                for await (const c of req) {
                    raw += c;
                    if (raw.length > 100000) throw Error('Message too large');
                }
                const { client, data } = JSON.parse(raw);
                if (
                    !['command', 'state', 'hello', 'refresh', 'notice', 'preview'].includes(
                        data?.type,
                    )
                )
                    throw Error('Invalid message');
                if (data.type === 'state' && !localRequest(req))
                    throw Error('主画面の状態は起動PCからのみ送信できます');
                if (data.type === 'state') lastState = data;
                for (const [id, r] of clients)
                    if (id !== client) r.write('data: ' + JSON.stringify(data) + '\n\n');
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end('{"ok":true}');
                return true;
            }
            return false;
        },
    };
}
