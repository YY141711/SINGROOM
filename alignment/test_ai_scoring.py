# SPDX-License-Identifier: GPL-3.0-only
import tempfile
import unittest
import wave
from pathlib import Path
from ai_scoring_worker import read_pcm, attach_rms


class AiAudioTests(unittest.TestCase):
    def test_pcm_validation_and_true_rms(self):
        with tempfile.TemporaryDirectory() as folder:
            file = Path(folder) / "audio.wav"
            with wave.open(str(file), "wb") as target:
                target.setnchannels(1)
                target.setsampwidth(2)
                target.setframerate(16000)
                target.writeframes(b"\x00\x40" * 16000)
            audio = read_pcm(file)
            frames = attach_rms([{"t": 0.5}], audio)
            self.assertAlmostEqual(frames[0]["rms"], 0.5)
            with wave.open(str(file), "wb") as target:
                target.setnchannels(2)
                target.setsampwidth(2)
                target.setframerate(16000)
                target.writeframes(b"\x00" * 64000)
            with self.assertRaises(ValueError):
                read_pcm(file)
