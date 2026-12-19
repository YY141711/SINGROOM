// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { toggleFavorite } from '../public/users-model.js';
import { bgmTracks } from '../public/performance-model.js';
import { TECHNIQUES, markSVG } from '../public/technique-marks.js';
test('Guest cannot register favorites; normal users can add and remove without duplicates', () => {
    const library = { users: [{ id: 'guest' }, { id: 'u' }], songs: [{ id: 's' }] };
    assert.throws(() => toggleFavorite(library, 'guest', 's', true));
    assert.equal(library.users[0].favorites, undefined);
    toggleFavorite(library, 'u', 's', true);
    toggleFavorite(library, 'u', 's', true);
    assert.deepEqual(library.users[1].favorites, ['s']);
    toggleFavorite(library, 'u', 's', false);
    assert.deepEqual(library.users[1].favorites, []);
});
test('Each BGM preserves its own volume and legacy tracks default to full source gain', () => {
    assert.equal(bgmTracks({ standbyBgm: '/media/a.wav' }, 'standby')[0].volume, 1);
    const tracks = bgmTracks(
        {
            standbyBgms: [
                { url: '/media/a', volume: 0.2 },
                { url: '/media/b', volume: 0.8 },
            ],
        },
        'standby',
    );
    assert.deepEqual(
        tracks.map((t) => t.volume),
        [0.2, 0.8],
    );
    assert.equal(
        bgmTracks({ resultBgm: '/media/r', resultTrackVolume: 0.3 }, 'result')[0].volume,
        0.3,
    );
});
test('Technique marks use distinct colors and accessible labels', () => {
    assert.equal(new Set(Object.values(TECHNIQUES).map((t) => t.color)).size, 4);
    for (const [type, m] of Object.entries(TECHNIQUES)) {
        assert.ok(markSVG(type).includes(m.color));
        assert.ok(markSVG(type).includes(m.label));
    }
});
