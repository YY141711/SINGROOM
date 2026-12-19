// SPDX-License-Identifier: GPL-3.0-only
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { localRequest } from './room-service.mjs';
import { readLibrary, writeLibrary, atomicJSON } from './data-store.mjs';
import { setupReadiness } from './setup-readiness.mjs';
import { scoreAiFrames } from './public/ai-scoring-model.js';
import { scoringPolicy } from './public/scoring-policy.js';

const active = new Set();
export const aiScoringBusy = () => active.size > 0;
const send = (res, status, data) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(data));
};
function directory(root, relative) {
    let current = root;
    for (const part of relative.split('/')) {
        current = path.join(current, part);
        if (!fs.existsSync(current)) fs.mkdirSync(current);
        if (fs.lstatSync(current).isSymbolicLink() || !fs.statSync(current).isDirectory())
            throw Error('Unsafe AI storage directory');
    }
    return current;
}
async function receive(req, max) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
        size += chunk.length;
        if (size > max) throw Error('AI upload exceeds the size limit');
        chunks.push(chunk);
    }
    return Buffer.concat(chunks);
}
export function validateAiRequest(data) {
    if (
        typeof data.historyId !== 'string' ||
        data.historyId.length > 80 ||
        !Number.isInteger(data.mic) ||
        data.mic < 1 ||
        data.mic > 4 ||
        !['cpu', 'auto', 'cuda'].includes(data.device) ||
        !Array.isArray(data.notes) ||
        !data.notes.length ||
        data.notes.length > 20000 ||
        !Array.isArray(data.segments) ||
        !data.segments.length ||
        data.segments.length > 4000
    )
        throw Error('Invalid AI scoring request');
    const notes = data.notes.map((n) => {
        if (
            ![n.start, n.end, n.midi].every(Number.isFinite) ||
            n.start < 0 ||
            n.end <= n.start ||
            n.end > 86400 ||
            n.midi < 0 ||
            n.midi > 127
        )
            throw Error('Invalid AI reference note');
        return {
            start: n.start,
            end: n.end,
            midi: n.midi,
            chorus: n.chorus === true,
            kind: n.kind === 'interlude' ? 'interlude' : 'note',
            scoring: n.scoring !== false,
            confidence: Number.isFinite(n.confidence)
                ? Math.max(0, Math.min(1, n.confidence))
                : undefined,
            manualEdited: n.manualEdited === true,
            phraseId: Number.isInteger(n.phraseId) ? n.phraseId : undefined,
        };
    });
    if (notes.some((n, i) => i && n.start < notes[i - 1].end - 0.00001))
        throw Error('Overlapping AI reference notes');
    const segments = data.segments.map((s) => {
        if (
            ![s.start, s.end, s.tempo, s.key].every(Number.isFinite) ||
            s.start < 0 ||
            s.end <= s.start ||
            s.end > 600 ||
            s.tempo < 0.5 ||
            s.tempo > 2 ||
            !Number.isInteger(s.key) ||
            Math.abs(s.key) > 24
        )
            throw Error('Invalid AI recording clock');
        return { start: s.start, end: s.end, tempo: s.tempo, key: s.key };
    });
    if (segments.some((s, i) => i && s.start < segments[i - 1].end - 0.00001))
        throw Error('Overlapping AI recording segments');
    return {
        historyId: data.historyId,
        early: data.early === true,
        mic: data.mic,
        notes,
        segments,
        device: data.device,
        policy: scoringPolicy(data.policy),
        autoMicLatency: data.autoMicLatency === true,
        octaves: data.octaves !== false,
        gate: Number.isFinite(data.gate) ? Math.max(0.0001, Math.min(0.2, data.gate)) : 0.015,
    };
}

export function createAiScoringService({
    root,
    userRoot,
    dbFile,
    blocked = () => false,
    allowEarly = () => false,
    readiness = () => setupReadiness(root),
    launch = spawn,
}) {
    const jobs = new Map();
    let running = false,
        registering = false;
    const modelDir = () => directory(userRoot, 'models/ai-scoring');
    const checkpoint = () => path.join(modelDir(), 'model.ckpt');
    const modelInfo = () => {
        try {
            const metadata = path.join(modelDir(), 'metadata.json');
            if (fs.lstatSync(metadata).isSymbolicLink() || fs.statSync(metadata).size > 8192)
                return null;
            const info = JSON.parse(fs.readFileSync(metadata));
            const file = checkpoint();
            if (
                info.approved !== true ||
                !/^[a-f0-9]{64}$/.test(info.sha256) ||
                fs.lstatSync(file).isSymbolicLink() ||
                !fs.statSync(file).isFile()
            )
                return null;
            return info;
        } catch {
            return null;
        }
    };
    function mergeResult(entry, job) {
        if (!entry?.results?.some(result => result.mic === job.data.mic)) return false;
        entry.aiResults ||= [];
        const value = {
            mic: job.data.mic,
            state: job.state,
            progress: job.progress,
            result: job.result,
            error: job.error,
            model: job.model,
            device: job.device,
            elapsedSeconds: job.elapsedSeconds,
            rtf: job.rtf,
            pipeline: 'pesto-yin-370',
            inferenceSeconds: job.inferenceSeconds,
            completedAt: new Date().toISOString(),
        };
        entry.aiResults = entry.aiResults.filter((r) => r.mic !== value.mic).concat(value);
        return true;
    }
    function persist(job) {
        const library = readLibrary(dbFile);
        const entry = library.history.find(item => item.id === job.data.historyId);
        if (mergeResult(entry, job)) writeLibrary(dbFile, library);
    }
    function cleanup(job) {
        clearTimeout(job.timer);
        active.delete(job.id);
        if (job.folder) {
            try {
                fs.rmSync(job.folder, { recursive: true, force: true });
            } catch (error) {
                job.warning = 'Temporary recording could not be removed: ' + error.message;
            }
        }
    }
    async function pump(previousWorker = null, previousHistory = null) {
        if (running) return;
        const job = [...jobs.values()].find((j) => j.state === 'queued');
        // Reuse Python imports only within one performance. Each microphone
        // still has its own recording, inference request and cancellation.
        if (previousWorker && (!job || job.data.historyId !== previousHistory)) {
            previousWorker.stdin.end();
            previousWorker = null;
        }
        if (!job) return;
        running = true;
        job.state = 'running';
        job.stage = 'loading';
        const started = performance.now();
        try {
            const info = modelInfo();
            if (!info) throw Error('AI model is no longer available');
            const request = {
                checkpoint: checkpoint(),
                sha256: info.sha256,
                device: job.data.device,
                audio: path.join(job.folder, 'audio.wav'),
                output: path.join(job.folder, 'result.json'),
            };
            fs.writeFileSync(path.join(job.folder, 'request.json'), JSON.stringify(request));
            await new Promise((resolve, reject) => {
                const child =
                    previousWorker ??
                    launch(
                        path.join(root, 'runtime/python/python.exe'),
                        [
                            '-u',
                            path.join(root, 'alignment/ai_scoring_worker.py'),
                            '--queue',
                            path.join(job.folder, 'request.json'),
                        ],
                        {
                            windowsHide: true,
                            cwd: root,
                            stdio: ['pipe', 'pipe', 'pipe'],
                            env: {
                                ...process.env,
                                HF_HUB_OFFLINE: '1',
                                TRANSFORMERS_OFFLINE: '1',
                                OMP_NUM_THREADS: '2',
                                MKL_NUM_THREADS: '2',
                                PYTHONUNBUFFERED: '1',
                            },
                        },
                    );
                job.child = child;
                if (child.pid)
                    fs.writeFileSync(
                        path.join(job.folder, 'process.json'),
                        JSON.stringify({ pid: child.pid }),
                    );
                // Protect queued jobs as well as the active worker from cache deletion/update.
                let output = '',
                    errors = '';
                const timeout = setTimeout(() => {
                    job.timedOut = true;
                    child.kill();
                }, 30 * 60000);
                const onOutput = (chunk) => {
                    output += chunk;
                    if (output.length > 65536) output = output.slice(-32768);
                    const lines = output.split('\n');
                    output = lines.pop();
                    for (const line of lines) {
                        if (line.trim() === 'SINGROOM_COMPLETE') {
                            clearTimeout(timeout);
                            child.stdout.off('data', onOutput);
                            child.stderr.off('data', onErrorText);
                            child.off('error', onError);
                            child.off('close', onClose);
                            job.reusable = true;
                            resolve();
                            return;
                        }
                        if (line.startsWith('SINGROOM_AI:')) {
                            try {
                                const event = JSON.parse(line.slice(12));
                                if (Number.isFinite(event.progress))
                                    job.progress = Math.max(
                                        job.progress,
                                        Math.min(0.99, event.progress),
                                    );
                                if (['loading', 'pitch', 'verification'].includes(event.stage))
                                    job.stage = event.stage;
                            } catch {}
                        }
                    }
                };
                const onErrorText = (chunk) => {
                    errors = (errors + chunk).slice(-4000);
                };
                const onError = (error) => {
                    clearTimeout(timeout);
                    reject(error);
                };
                const onClose = (code) => {
                    clearTimeout(timeout);
                    if (job.timedOut) reject(Error('AI analysis timed out'));
                    else if (code !== 0) reject(Error(errors || 'AI analysis failed'));
                    else resolve();
                };
                child.stdout.on('data', onOutput);
                child.stderr.on('data', onErrorText);
                child.once('error', onError);
                child.once('close', onClose);
                if (!previousWorker) child.stdin?.on('error', () => child.kill());
                else
                    child.stdin.write(JSON.stringify(path.join(job.folder, 'request.json')) + '\n');
            });
            if (job.cancelled) throw Error('AI analysis cancelled');
            const file = path.join(job.folder, 'result.json');
            if (fs.statSync(file).size > 12 * 1024 * 1024) throw Error('Invalid AI result size');
            const measured = JSON.parse(fs.readFileSync(file));
            if (!Array.isArray(measured.frames) || measured.frames.length > 31000)
                throw Error('Invalid AI frames');
            job.result = scoreAiFrames(
                measured.frames,
                job.data.notes,
                job.data.segments,
                job.data.octaves,
                job.data.gate,
                {
                    policy: job.data.policy,
                    autoMicLatency: job.data.autoMicLatency,
                    listening: measured.listening,
                },
            );
            job.model = measured.model;
            job.result.diagnostics ||= {};
            job.result.diagnostics.verifiedFrames = Number(measured.verified_frames) || 0;
            job.device = measured.device;
            job.inferenceSeconds = measured.elapsed_seconds;
            job.elapsedSeconds = (performance.now() - started) / 1000;
            job.rtf =
                measured.duration_seconds > 0
                    ? job.elapsedSeconds / measured.duration_seconds
                    : measured.rtf;
            job.state = 'done';
            job.progress = 1;
        } catch (error) {
            job.state = job.cancelled ? 'cancelled' : 'error';
            job.error = String(error.message).slice(-1800);
        } finally {
            try {
                persist(job);
            } catch (error) {
                job.warning = error.message;
            }
            const worker = job.reusable && !job.child.killed ? job.child : null;
            delete job.child;
            cleanup(job);
            running = false;
            pump(worker, job.data.historyId);
        }
    }
    const publicJob = (job) => ({
        id: job.id,
        state: job.state,
        progress: job.progress,
        stage: job.stage,
        result: job.result,
        error: job.error,
        warning: job.warning,
        model: job.model,
        device: job.device,
        elapsedSeconds: job.elapsedSeconds,
        rtf: job.rtf,
        inferenceSeconds: job.inferenceSeconds,
    });
    async function route(req, res, url) {
        if (!url.pathname.startsWith('/api/ai-scoring/')) return false;
        if (
            !localRequest(req) &&
            !(url.pathname === '/api/ai-scoring/status' && req.method === 'GET')
        ) {
            send(res, 403, { error: 'AI scoring is available on the host PC only' });
            return true;
        }
        try {
            if (url.pathname === '/api/ai-scoring/status' && req.method === 'GET') {
                const installed = (await readiness()).aiScoring === true,
                    info = modelInfo();
                send(res, 200, {
                    installed,
                    model: info && { name: info.name, sha256: info.sha256 },
                    ready: installed && !!info,
                    busy: aiScoringBusy(),
                    maxSeconds: 600,
                });
            } else if (
                ['/api/ai-scoring/model', '/api/ai-scoring/model-installed'].includes(
                    url.pathname,
                ) &&
                req.method === 'POST'
            ) {
                if (aiScoringBusy() || blocked() || registering) {
                    send(res, 409, { error: 'Wait for analysis or setup to finish' });
                    return true;
                }
                if (req.headers['x-singroom-trusted-model'] !== 'yes')
                    throw Error('Acknowledge the trusted model source first');
                registering = true;
                const registration = 'model-' + randomUUID();
                active.add(registration);
                try {
                    const installed = url.pathname.endsWith('model-installed');
                    const source = path.join(
                        root,
                        'runtime/python/Lib/site-packages/pesto/weights/mir-1k_g7.ckpt',
                    );
                    if (
                        installed &&
                        (fs.lstatSync(source).isSymbolicLink() ||
                            fs.statSync(source).size > 50 * 1024 * 1024)
                    )
                        throw Error('Unsafe model path');
                    const bytes = installed
                        ? fs.readFileSync(source)
                        : await receive(req, 50 * 1024 * 1024);
                    if (!bytes.length) throw Error('Empty model');
                    const info = {
                        name: 'PESTO',
                        sha256: createHash('sha256').update(bytes).digest('hex'),
                        approved: true,
                        registeredAt: new Date().toISOString(),
                    };
                    // Official pesto-pitch 2.0.1 PyPI wheel, verified separately. Never
                    // implicitly unpickle whatever a future package puts at this path.
                    if (
                        installed &&
                        info.sha256 !==
                            '16c32e06ddd950e3e4866dfa3c7f8a87c4988f8adf43e57977b189f031f26f3e'
                    )
                        throw Error(
                            'Installed model differs from the verified PESTO 2.0.1 checkpoint',
                        );
                    const temporary = path.join(modelDir(), randomUUID() + '.tmp');
                    try {
                        fs.writeFileSync(temporary, bytes, { flag: 'wx' });
                        fs.renameSync(temporary, checkpoint());
                    } finally {
                        fs.rmSync(temporary, { force: true });
                    }
                    atomicJSON(path.join(modelDir(), 'metadata.json'), info);
                    send(res, 200, { ok: true });
                } finally {
                    registering = false;
                    active.delete(registration);
                }
            } else if (url.pathname === '/api/ai-scoring/jobs' && req.method === 'POST') {
                if (blocked() || registering) {
                    send(res, 409, { error: 'Wait for analysis or setup to finish' });
                    return true;
                }
                if (!modelInfo() || !(await readiness()).aiScoring)
                    throw Error('Install AI scoring and register a trusted model first');
                if (blocked() || registering) {
                    send(res, 409, { error: 'Wait for analysis or setup to finish' });
                    return true;
                }
                const data = validateAiRequest(
                    JSON.parse((await receive(req, 2 * 1024 * 1024)).toString()),
                );
                const history = readLibrary(dbFile).history.find((h) => h.id === data.historyId);
                const hasResult = history?.results?.some(result => result.mic === data.mic);
                if (!hasResult && (history || !data.early || !allowEarly(data.historyId)))
                    throw Error('Ordinary result not found');
                if (
                    [...jobs.values()].some(
                        (j) => j.data.historyId === data.historyId && j.data.mic === data.mic,
                    )
                )
                    throw Error('This microphone already has an AI analysis');
                if (active.size >= 8) {
                    send(res, 409, { error: 'AI queue is full; ordinary scoring is saved' });
                    return true;
                }
                for (const [id, job] of jobs)
                    if (jobs.size > 30 && ['done', 'error', 'cancelled'].includes(job.state))
                        jobs.delete(id);
                const id = randomUUID(),
                    folder = directory(userRoot, 'cache/jobs/ai-' + id);
                const job = { id, folder, data, state: 'upload', stage: 'loading', progress: 0 };
                // Main process PID also protects a queued upload, before a worker exists.
                fs.writeFileSync(
                    path.join(folder, 'process.json'),
                    JSON.stringify({ pid: process.pid }),
                );
                jobs.set(id, job);
                active.add(id);
                job.timer = setTimeout(() => {
                    if (job.state !== 'upload') return;
                    job.state = 'error';
                    job.error = 'Audio upload timed out';
                    try {
                        persist(job);
                    } finally {
                        cleanup(job);
                    }
                }, 120000);
                send(res, 201, { id });
            } else {
                const match =
                    /^\/api\/ai-scoring\/jobs\/([a-f0-9-]{36})(\/(?:audio|cancel))?$/.exec(
                        url.pathname,
                    );
                const job = match && jobs.get(match[1]);
                if (!job) {
                    send(res, 404, { error: 'AI analysis not found' });
                    return true;
                }
                if (!match[2] && req.method === 'GET') send(res, 200, publicJob(job));
                else if (match[2] === '/cancel' && req.method === 'POST') {
                    if (['done', 'error', 'cancelled'].includes(job.state)) {
                        send(res, 200, publicJob(job));
                        return true;
                    }
                    job.cancelled = true;
                    if (job.child) job.child.kill();
                    else {
                        job.state = 'cancelled';
                        try {
                            persist(job);
                        } finally {
                            cleanup(job);
                        }
                    }
                    send(res, 200, { ok: true });
                } else if (
                    match[2] === '/audio' &&
                    req.method === 'PUT' &&
                    job.state === 'upload'
                ) {
                    job.state = 'receiving';
                    clearTimeout(job.timer);
                    try {
                        const audio = await receive(req, 16000 * 600 * 2 + 44);
                        if (job.cancelled) {
                            send(res, 202, { cancelled: true });
                            return true;
                        }
                        fs.writeFileSync(path.join(job.folder, 'audio.wav'), audio);
                        job.state = 'queued';
                        job.stage = 'queued';
                        send(res, 202, { id: job.id });
                        pump();
                    } catch (error) {
                        job.state = job.cancelled ? 'cancelled' : 'error';
                        job.error = job.cancelled ? null : error.message;
                        try {
                            persist(job);
                        } finally {
                            cleanup(job);
                        }
                        throw error;
                    }
                } else send(res, 405, { error: 'Invalid AI operation' });
            }
        } catch (error) {
            send(res, 400, { error: error.message });
        }
        return true;
    }
    route.attachCompleted = entry => {
        for (const job of jobs.values()) {
            if (job.data.historyId === entry.id && ['done', 'error', 'cancelled'].includes(job.state))
                mergeResult(entry, job);
        }
    };
    return route;
}
