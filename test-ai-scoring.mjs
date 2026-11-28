// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { additionalScoring } from './public/ai-scoring.js';
test('Disabled AI never calls inference; failed AI retains ordinary score', async () => {
    const ordinary = { score: 90 };
    let calls = 0;
    const infer = async () => {
        calls++;
        throw Error('model unavailable');
    };
    const base = {
        ordinary,
        audio: { duration: 10 },
        reference: { notes: [{ start: 0, end: 1, midi: 60 }] },
        infer,
    };
    assert.equal((await additionalScoring({ ...base, enabled: false })).state, 'disabled');
    assert.equal(calls, 0);
    const failed = await additionalScoring({ ...base, enabled: true });
    assert.equal(failed.state, 'error');
    assert.equal(failed.ordinary, ordinary);
});
