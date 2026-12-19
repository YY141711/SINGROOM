# SPDX-License-Identifier: GPL-3.0-only
import unittest
import numpy as np
from melody import notes_from_frames, midi_bytes


class MelodyTests(unittest.TestCase):
    def test_short_terminal_syllable_needs_a_stable_pitch_and_confidence(self):
        def run(length, confidence, jump):
            f = [220] * 30 + [220 * 2 ** (jump / 12)] * length + [0] * 8
            c = [1] * 30 + [confidence] * length + [0] * 8
            return notes_from_frames(f, c, [0.2] * len(f), minimum=0.04)

        self.assertEqual([n["midi"] for n in run(4, 1, 3)], [57, 60])
        for args in [(3, 1, 3), (4, 0.6, 3), (4, 1, 12), (4, 1, 1)]:
            self.assertEqual(len(run(*args)), 1)

    def test_voiced_note_rest_and_confidence(self):
        f = np.full(100, 220.0)
        c = np.full(100, 0.95)
        e = np.full(100, 0.2)
        e[30:60] = 0
        notes = notes_from_frames(f, c, e)
        self.assertEqual(
            [(n["start"], n["end"], n["midi"]) for n in notes], [(0, 0.3, 57), (0.6, 1, 57)]
        )
        self.assertEqual(notes_from_frames(f, c * 0.1, e), [])
        self.assertTrue(midi_bytes(notes).startswith(b"MThd"))

    def test_short_spikes_and_silence_are_not_notes(self):
        self.assertEqual(notes_from_frames([220] * 4, [1] * 4, [0.2] * 4), [])
        self.assertEqual(notes_from_frames([0] * 100, [1] * 100, [0] * 100), [])

    def test_vibrato_does_not_fragment_sustained_note(self):
        t = np.arange(300) * 0.01
        pitch = 60 + 0.55 * np.sin(2 * np.pi * 6 * t)
        f = 440 * 2 ** ((pitch - 69) / 12)
        notes = notes_from_frames(f, np.ones(300), np.full(300, 0.2))
        self.assertEqual(len(notes), 1)
        self.assertEqual(notes[0]["midi"], 60)
        self.assertEqual(notes[0]["end"], 3)

    def test_confidence_dropout_is_repaired_but_rest_is_preserved(self):
        f = np.full(200, 220.0)
        c = np.ones(200)
        e = np.full(200, 0.2)
        c[40:44] = 0
        self.assertEqual(len(notes_from_frames(f, c, e)), 1)
        e[90:94] = 0
        self.assertEqual(len(notes_from_frames(f, c, e)), 2)

    def test_sustained_semitone_change_is_preserved(self):
        f = 440 * 2 ** ((np.r_[np.full(100, 60.0), np.full(100, 61.0)] - 69) / 12)
        notes = notes_from_frames(f, np.ones(200), np.full(200, 0.2))
        self.assertEqual([n["midi"] for n in notes], [60, 61])
        self.assertAlmostEqual(notes[1]["start"], 1.0, delta=0.04)


if __name__ == "__main__":
    unittest.main()
