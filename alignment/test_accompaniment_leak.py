# SPDX-License-Identifier: GPL-3.0-only
import unittest

import numpy as np

from accompaniment_leak import suppress_leakage
from f0_validation import repair_pitch_islands


class AccompanimentLeakTests(unittest.TestCase):
    def test_same_register_instrument_is_reduced_without_removing_voice_harmonics(self):
        rate = 16000
        time = np.arange(rate * 3) / rate
        backing = 0.24 * np.sin(2 * np.pi * 220 * time)
        voice_region = (time >= 1) & (time < 2)
        phase = 2 * np.pi * 220 * time + 1.5 * np.sin(2 * np.pi * 5 * time)
        voice = voice_region * (0.065 * np.sin(phase) + 0.05 * np.sin(2 * phase))
        leaked = 0.17 * backing + voice
        cleaned = suppress_leakage(leaked[:, None], backing[:, None], rate)[:, 0]
        rest = slice(int(0.2 * rate), int(0.8 * rate))
        overlap = slice(int(1.25 * rate), int(1.75 * rate))
        self.assertLess(np.std(cleaned[rest]), 0.1 * np.std(leaked[rest]))
        self.assertLess(
            np.std(cleaned[overlap] - voice[overlap]), np.std(leaked[overlap] - voice[overlap])
        )
        self.assertGreater(np.std(cleaned[overlap]), 0.8 * np.std(voice[overlap]))

    def test_direct_vocal_with_no_accompaniment_is_preserved(self):
        voice = np.random.default_rng(25).normal(size=(3800, 2)).astype(np.float32) * 0.1
        cleaned = suppress_leakage(voice, np.zeros_like(voice), 16000)
        np.testing.assert_allclose(voice, cleaned, atol=1e-6)

    def test_short_high_and_low_pitch_errors_are_corrected_but_sung_note_is_retained(self):
        rate = 16000
        time = np.arange(rate) / rate
        for false_note in (57, 76, 81):
            for real_jump in (False, True):
                with self.subTest(false_note=false_note, real_jump=real_jump):
                    changed = (time >= 0.35) & (time < 0.44) & real_jump
                    hz = np.where(changed, 440 * 2 ** ((false_note - 69) / 12), 440)
                    audio = 0.1 * np.sin(np.cumsum(hz) * (2 * np.pi / rate))
                    frames = [
                        {"t": i * 0.01, "midi": false_note if 35 <= i < 44 else 69,
                         "confidence": 0.9, "rms": 0.06}
                        for i in range(100)
                    ]
                    fixed = repair_pitch_islands(frames, audio, 0.01, rate)
                    if real_jump:
                        self.assertEqual(fixed, 0)
                        self.assertEqual(frames[39]["midi"], false_note)
                    else:
                        self.assertGreaterEqual(fixed, 6)
                        self.assertAlmostEqual(frames[39]["midi"], 69, delta=0.3)
