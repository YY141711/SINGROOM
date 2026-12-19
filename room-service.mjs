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
export function roomService(root, port, { lan = true } = {}) {
    const file = path.join(root, 'data/room-token.txt');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (!fs.existsSync(file)) fs.writeFileSync(file, randomBytes(24).toString('hex'));
    let token = fs.readFileSync(file, 'utf8').trim();
    const matches = (value) =>
        typeof value === 'string' &&
        Buffer.byteLength(value) === Buffer.byteLength(token) &&
        timingSafeEqual(Buffer.from(value), Buffer.from(token));
    let stageClient;
    const reservations = new Map();
    const send = (res, status, payload) => {
        if (res.destroyed) return;
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(payload));
    };
    const event = (stream, data) => stream.write('data: ' + JSON.stringify(data) + '\n\n');
    function settle(request, status, outcome) {
        clearTimeout(request.timer);
        request.result = { outcome };
        for (const res of request.waiting) send(res, status, request.result);
        request.waiting.clear();
        if (outcome !== 'reserved') reservations.delete(request.id);
    }
    function reserve(res, data) {
        const { requestId, value } = data;
        if (!/^[\w-]{1,80}$/.test(requestId ?? '') || typeof requestId !== 'string' ||
            typeof value?.songId !== 'string' || !/^[\w-]{1,100}$/.test(value.songId) ||
            typeof value.userId !== 'string' || !value.userId || value.userId.length > 160 ||
            !Number.isInteger(value.key) || Math.abs(value.key) > 6 ||
            typeof value.priority !== 'boolean' || typeof value.guide !== 'boolean' ||
            !Number.isFinite(value.guideLevel) || value.guideLevel < 0 || value.guideLevel > 1
        ) throw Error('Invalid reservation');
        const selection = JSON.stringify([value.songId, value.userId, value.key, value.priority,
            value.guide, value.guideLevel]);
        const existing = reservations.get(requestId);
        if (existing) {
            if (existing.selection !== selection) return send(res, 409, { error: 'Invalid reservation request' });
            if (existing.result) return send(res, 200, existing.result);
            existing.waiting.add(res);
            res.once('close', () => existing.waiting.delete(res));
            return;
        }
        if (!clients.has(stageClient)) return send(res, 200, { outcome: 'offline' });
        if (reservations.size >= 512) {
            const completed = [...reservations.values()].find(item => item.result);
            if (!completed) return send(res, 200, { outcome: 'unconfirmed' });
            reservations.delete(completed.id);
        }
        const request = { id: requestId, selection, stage: clients.get(stageClient), waiting: new Set([res]) };
        reservations.set(requestId, request);
        res.once('close', () => request.waiting.delete(res));
        request.timer = setTimeout(() => settle(request, 200, 'unconfirmed'), 4000);
        event(request.stage, data);
    }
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
                    (lan ? addresses() : [])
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
                    if (clients.get(id) !== res) return;
                    clients.delete(id);
                    if (stageClient !== id) return;
                    stageClient = null;
                    lastState = null;
                    for (const request of reservations.values()) {
                        if (!request.result && request.stage === res) settle(request, 200, 'unconfirmed');
                    }
                    for (const stream of clients.values())
                        event(stream, { type: 'state', state: { phase: 'idle', queue: [] } });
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
                    !['command', 'state', 'hello', 'refresh', 'notice', 'preview', 'reservationResult'].includes(
                        data?.type,
                    )
                )
                    throw Error('Invalid message');
                if (data.type === 'state' && !localRequest(req))
                    throw Error('主画面の状態は起動PCからのみ送信できます');
                if (data.type === 'reservationResult') {
                    const request = reservations.get(data.requestId);
                    if (!localRequest(req) || !request || request.result ||
                        clients.get(client) !== request.stage) {
                        send(res, 200, { ok: false });
                        return true;
                    }
                    settle(request, 200, data.accepted === true ? 'reserved' : 'unavailable');
                    send(res, 200, { ok: true });
                    return true;
                }
                if (data.type === 'command' && data.cmd === 'queue' && 'requestId' in data) {
                    reserve(res, data);
                    return true;
                }
                if (data.type === 'state' && clients.has(client)) {
                    stageClient = client;
                    lastState = data;
                }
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
