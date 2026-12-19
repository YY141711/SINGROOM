// SPDX-License-Identifier: GPL-3.0-only
import { userRootFor } from './data-store.mjs';
import { aiScoringBusy } from './ai-scoring-service.mjs';
import { localFile } from './local-content.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const root = path.dirname(fileURLToPath(import.meta.url));
const userRoot = userRootFor(root);
const python = path.join(root, 'runtime/python/python.exe');
const jobs = new Map();
const pending = new Set();
export const alignmentBusy = () => pending.size > 0;
const send = (res, status, data) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(data));
};
const finite = (n) => typeof n === 'number' && Number.isFinite(n);
function limit(value, fallback, min, max) {
    if (value === undefined) return fallback;
    if (!Number.isFinite(value) || value < min || value > max)
        throw Error('解析負荷の設定範囲を確認してください');
    return value;
}
function validate(d) {
    if (d.operation === 'status') return { operation: 'status' };
    if (['separate', 'melody'].includes(d.operation))
        d = {
            method: 'auto',
            model: 'base',
            device: 'auto',
            threshold: 0.35,
            ...d,
            lines: [{ text: '解析' }],
        };
    if (!['align', 'tokenize', 'separate', 'melody'].includes(d.operation))
        throw Error('解析操作を確認してください');
    if (
        !Array.isArray(d.lines) ||
        !d.lines.length ||
        d.lines.length > 500 ||
        d.lines.some((c) => typeof c.text !== 'string' || c.text.length > 2000) ||
        d.lines.reduce((n, c) => n + c.text.length, 0) > 30000
    )
        throw Error('歌詞は1〜500行・合計30000文字までです');
    if (!d.lines.some((c) => c.text.trim())) throw Error('歌詞を入力してください');
    const lines = d.lines.map((c) => ({
        text: c.text,
        kind: c.kind === 'interlude' ? 'interlude' : undefined,
        chorus: Boolean(c.chorus),
        lineBreak: c.lineBreak,
        part: c.part,
        lane: c.lane,
        start: finite(c.start) ? c.start : null,
        end: finite(c.end) ? c.end : null,
        words: Array.isArray(c.words)
            ? c.words.map((w) => ({
                  surface: String(w.surface ?? w.text ?? ''),
                  reading: String(w.reading ?? ''),
                  reading_source: w.reading_source,
              }))
            : [],
    }));
    if (d.operation === 'tokenize') return { operation: 'tokenize', lines };
    if (!['auto', 'stable-ts', 'whisperx'].includes(d.method)) throw Error('解析方式が無効です');
    if (!['tiny', 'base', 'small', 'medium'].includes(d.model)) throw Error('モデルが無効です');
    if (!['auto', 'cpu', 'cuda'].includes(d.device)) throw Error('デバイスが無効です');
    if (!finite(d.threshold) || d.threshold < 0 || d.threshold > 1)
        throw Error('confidenceのしきい値は0〜1です');
    if (d.melody_engine !== undefined && !['torchcrepe', 'pesto'].includes(d.melody_engine))
        throw Error('メロディの解析方式を確認してください');
    if (
        d.melody_boundaries !== undefined &&
        !['standard', 'experimental'].includes(d.melody_boundaries)
    )
        throw Error('メロディの音符の分け方を確認してください');
    if (d.input_mode !== undefined && !['separate', 'vocal', 'original'].includes(d.input_mode))
        throw Error('メロディの解析音源を確認してください');
    if (
        d.analysis_range &&
        (!finite(d.analysis_range.start) ||
            !finite(d.analysis_range.end) ||
            d.analysis_range.start < 0 ||
            d.analysis_range.end <= d.analysis_range.start ||
            d.analysis_range.end > 1800)
    )
        throw Error('メロディ再解析の開始・終了時刻を確認してください');
    let source, cache_key;
    if (d.source?.type !== 'file')
        throw Error('ローカル解析用音声を指定してください。URL取得は廃止しました');
    const dest = localFile(userRoot, d.source.url);
    source = { type: 'file', path: dest };
    cache_key = 'local-' + createHash('sha256').update(d.source.url).digest('hex').slice(0, 24);
    if (
        d.use_anchors &&
        lines.some((c) => !finite(c.start) || !finite(c.end) || c.start < 0 || c.end <= c.start)
    )
        throw Error('行時刻を利用する場合は、全行の開始・終了を入力してください');
    if (d.use_anchors && lines.some((c, i) => i && c.start < lines[i - 1].end - 0.001))
        throw Error('行時刻が重なっています。重なりを直すか「行時刻を利用」をOFFにしてください');
    return {
        operation: d.operation,
        synthetic: Boolean(d.synthetic),
        source,
        cache_key,
        lines,
        method: d.method,
        model: d.model,
        device: d.device,
        threshold: d.threshold,
        melody_engine: d.melody_engine || 'torchcrepe',
        ...(d.operation === 'melody' && d.melody_boundaries === 'experimental'
            ? { melody_boundaries: 'experimental' }
            : {}),
        input_mode: d.input_mode || 'separate',
        analysis_range: d.analysis_range
            ? { start: d.analysis_range.start, end: d.analysis_range.end }
            : null,
        duty_percent: limit(d.duty_percent, 50, 10, 100),
        memory_percent: limit(d.memory_percent, 50, 10, 90),
        audio_variant: d.audio_variant === 'generated_vocals' ? 'generated_vocals' : 'original',
        lead_focus: Boolean(d.lead_focus),
        use_anchors: Boolean(d.use_anchors),
        use_vocal_separation: Boolean(d.use_vocal_separation),
        compare_original: Boolean(d.compare_original),
        force: Boolean(d.force),
    };
}
function launch(request) {
    if (!fs.existsSync(python))
        throw Error(
            'ローカル解析の準備が必要です。本体の setup-alignment.cmd を実行してください。',
        );
    if (pending.size) throw Error('別の解析を実行中です。完了または中止後に実行してください。');
    const id = randomUUID(),
        dir = path.join(userRoot, 'cache/jobs', id);
    fs.mkdirSync(dir, { recursive: true });
    const input = path.join(dir, 'request.json'),
        output = path.join(dir, 'result.json');
    fs.writeFileSync(input, JSON.stringify(request));
    const job = {
        id,
        state: 'running',
        percent: 0,
        message: '解析プロセスを起動しています',
        created: Date.now(),
    };
    jobs.set(id, job);
    pending.add(id);
    const child = spawn(python, ['-u', path.join(root, 'alignment/worker.py'), input, output], {
        cwd: root,
        windowsHide: true,
        env: {
            ...process.env,
            PYTHONUTF8: '1',
            PYTHONIOENCODING: 'utf-8',
            SINGROOM_USER_DATA: userRoot,
        },
    });
    job.child = child;
    let buffer = '',
        stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    if (child.pid)
        fs.writeFileSync(path.join(dir, 'process.json'), JSON.stringify({ pid: child.pid }));
    child.stdout.on('data', (chunk) => {
        buffer += chunk.toString('utf8');
        let at;
        while ((at = buffer.indexOf('\n')) >= 0) {
            const line = buffer.slice(0, at);
            buffer = buffer.slice(at + 1);
            if (line.startsWith('@@SINGROOM@@')) {
                try {
                    const event = JSON.parse(line.slice(12));
                    job.message = event.message || job.message;
                    if (event.step !== undefined) job.step = event.step;
                    if (event.step_percent !== undefined) job.step_percent = event.step_percent;
                    else if (event.type === 'progress') job.step_percent = null;
                    if (event.percent !== undefined)
                        job.percent = Math.max(job.percent, event.percent);
                    if (event.type === 'error') job.error = event.message;
                } catch {}
            }
        }
        if (buffer.length > 100000) buffer = buffer.slice(-10000);
    });
    child.stderr.on('data', (b) => {
        stderr = (stderr + b.toString('utf8')).slice(-12000);
    });
    child.on('error', (err) => {
        job.error = err.message;
    });
    child.on('close', (code) => {
        pending.delete(id);
        clearTimeout(job.timer);
        delete job.child;
        delete job.timer;
        fs.rmSync(path.join(dir, 'process.json'), { force: true });
        if (job.state === 'cancelled') return;
        if (code === 0 && fs.existsSync(output)) {
            try {
                job.result = JSON.parse(fs.readFileSync(output, 'utf8'));
                job.state = 'done';
                job.percent = 100;
                job.message = '解析が完了しました';
            } catch (e) {
                job.state = 'error';
                job.error = e.message;
            }
        } else {
            job.state = 'error';
            job.error ||= '解析に失敗しました。依存関係・モデル・音声を確認してください。';
        }
        fs.writeFileSync(path.join(dir, 'worker.log'), stderr);
        for (const [key, j] of jobs)
            if (j.state !== 'running' && Date.now() - j.created > 3600000) jobs.delete(key);
    });
    job.timer = setTimeout(() => {
        job.error = '解析が2時間を超えたため停止しました';
        cancel(job, false);
    }, 7200000);
    return { id };
}
function cancel(job, mark = true) {
    if (mark) job.state = 'cancelled';
    const child = job.child;
    if (child?.pid) {
        if (process.platform === 'win32') {
            const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
                windowsHide: true,
            });
            killer.on('error', () => child.kill());
            killer.on('close', (code) => {
                if (code) child.kill();
            });
            const fallback = setTimeout(() => {
                if (job.child === child) child.kill();
            }, 1500);
            fallback.unref();
        } else child.kill();
    }
}
process.on('exit', () => {
    for (const job of jobs.values()) job.child?.kill();
});
export async function alignmentRoute(req, res, u) {
    if (!u.pathname.startsWith('/api/alignment')) return false;
    if (req.method === 'GET' && u.pathname === '/api/alignment/status') {
        send(res, 200, { installed: fs.existsSync(python), busy: pending.size > 0 });
        return true;
    }
    if (req.method === 'GET') {
        const id = u.pathname.split('/').at(-1),
            job = jobs.get(id);
        if (!job) {
            send(res, 404, { error: '解析ジョブが見つかりません' });
            return true;
        }
        const { child, timer, ...data } = job;
        send(res, 200, data);
        return true;
    }
    if (req.method === 'POST' && u.pathname.endsWith('/cancel')) {
        const job = jobs.get(u.pathname.split('/').at(-2));
        if (job?.state === 'running') cancel(job);
        send(res, 200, { ok: true });
        return true;
    }
    if (req.method === 'POST' && u.pathname === '/api/alignment') {
        if (aiScoringBusy()) {
            send(res, 409, { error: 'AI採点の解析が終わってから実行してください' });
            return true;
        }
        const chunks = [];
        let size = 0;
        for await (const c of req) {
            size += c.length;
            if (size > 2e6) throw Error('解析データが大きすぎます');
            chunks.push(c);
        }
        send(res, 202, launch(validate(JSON.parse(Buffer.concat(chunks)))));
        return true;
    }
    send(res, 405, { error: 'Method not allowed' });
    return true;
}
