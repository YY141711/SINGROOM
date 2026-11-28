# SPDX-License-Identifier: GPL-3.0-only
import unittest
import numpy as np
from lead import center_focus


class LeadTests(unittest.TestCase):
    def test_centred_lead_preserved_and_panned_backing_reduced(self):
        rate = 16000
        t = np.arange(rate) / rate
        lead = np.sin(2 * np.pi * 220 * t) * 0.2
        backing = np.sin(2 * np.pi * 880 * t) * 0.2
        result, applied = center_focus(np.stack([lead + backing, lead], axis=1))
        self.assertTrue(applied)
        amplitude = lambda x, f: abs(np.dot(x, np.exp(-2j * np.pi * f * t))) * 2 / rate
        self.assertGreater(amplitude(result, 220), 0.17)
        self.assertLess(amplitude(result, 880), 0.055)
        self.assertTrue(np.isfinite(result).all())

    def test_mono_never_claims_to_remove_backing(self):
        audio = np.ones((4096, 1), dtype=np.float32) * 0.1
        result, applied = center_focus(audio)
        self.assertFalse(applied)
        np.testing.assert_array_equal(audio, result)

    def test_interlude_is_not_searched_as_sung_text(self):
        from worker import align_lines

        class Forbidden:
            def align(self, *args):
                raise AssertionError("An instrumental cue is not sung text")

        original = [
            {
                "text": "保存した歌詞",
                "kind": "interlude",
                "start": 1,
                "end": 3,
                "words": [{"surface": "歌詞"}],
            }
        ]
        result = align_lines(
            original, np.zeros(64000), Forbidden(), Forbidden(), 0.35, False, False
        )
        self.assertEqual(result[0]["start"], 1)
        self.assertEqual(result[0]["end"], 3)
        self.assertEqual(result[0]["words"], [])
        self.assertTrue(result[0]["matched"])
        self.assertEqual(len(original[0]["words"]), 1)


if __name__ == "__main__":
    unittest.main()
