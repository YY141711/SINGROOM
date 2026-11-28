# SPDX-License-Identifier: GPL-3.0-only
import unittest
import tempfile
from pathlib import Path
from pesto_backend import pitch_frames, validate_checkpoint


class PestoAdapterTests(unittest.TestCase):
    def test_measured_pitch_and_unvoiced_are_separate(self):
        result = pitch_frames([440, 0, 220], [0.9, 0.1, 0.8])
        self.assertEqual([row["midi"] for row in result], [69, None, 57])
        self.assertEqual(result[2]["t"], 0.04)

    def test_invalid_output_or_missing_checkpoint_is_rejected(self):
        with self.assertRaises(ValueError):
            pitch_frames([440], [2])
        with self.assertRaises(ValueError):
            validate_checkpoint("missing.ckpt", "0" * 64)
        with tempfile.TemporaryDirectory() as folder:
            file = Path(folder) / "changed.ckpt"
            file.write_bytes(b"tampered")
            with self.assertRaisesRegex(ValueError, "mismatch"):
                validate_checkpoint(file, "0" * 64)
