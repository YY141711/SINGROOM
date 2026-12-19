// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { timelineHarness } from './helpers/timeline-harness.mjs';

test('Custom transport seeks on the existing standalone clock without editing song data', async () => {
    const h = timelineHarness();
    await h.ctx.openTimeline();
    let state;
    const transport = h.ctx.bindTimelineTransport((value) => (state = value));
    transport.seek(3.25);
    assert.equal(state.time, 3.25);
    assert.equal(state.playing, false);
    assert.equal(h.$('timelineUndo').disabled, true);
    transport.seek(-1);
    assert.equal(state.time, 0);
    transport.seek(9999);
    assert.equal(state.time, state.duration);
});
test('Custom transport and timeline seek use the same audio clock', async () => {
    const h = timelineHarness();
    await h.ctx.openTimeline();
    let state;
    h.ctx.bindTimelineTransport((value) => (state = value));
    h.$('timelineAudio').duration = 30;
    h.$('timelineAudio').paused = true;
    // The loaded source branch must update audio, not create a standalone clock.
    h.ctx.sourceFor = async () => ({ type: 'file', url: '/media/test.wav' });
    await h.ctx.loadPreviewPlayback();
    h.ctx.seek(2.75);
    assert.equal(h.$('timelineAudio').currentTime, 2.75);
    assert.equal(state.time, 2.75);
});
