// SPDX-License-Identifier: GPL-3.0-only
import fs from 'node:fs';
import path from 'node:path';
import { AiRecording } from '../public/ai-recording.js';
import { scoreAiFrames } from '../public/ai-scoring-model.js';

const [action, dir, destination] = process.argv.slice(2);
const file = (name) => path.join(dir, name);
if (action === 'record') {
    const bytes = fs.readFileSync(file('mic.f32'));
    const pcm = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4);
    const recording = new AiRecording();
    for (let end = 4096; end <= pcm.length; end += 1920) {
        recording.add(pcm.subarray(end - 4096, end), 48000, (end - 2048) / 48000);
    }
    fs.writeFileSync(file('segments.json'), JSON.stringify(recording.segments));
    fs.writeFileSync(file('mic.wav'), Buffer.from(await (await recording.wav()).arrayBuffer()));
} else if (action === 'score') {
    const read = (name) => JSON.parse(fs.readFileSync(file(name), 'utf8'));
    const { frames, model, device } = read('analysis.json');
    const segments = read('segments.json');
    const results = Object.fromEntries(
        Object.entries(read('refs.json')).map(([key, notes]) => [
            key,
            scoreAiFrames(frames, notes, segments),
        ]),
    );
    fs.writeFileSync(destination, JSON.stringify({ model, device, results }));
} else {
    throw Error('Expected record or score');
}
