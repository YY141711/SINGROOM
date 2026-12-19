# SPDX-License-Identifier: GPL-3.0-only
import json
import math
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
import numpy as np
from f0_validation import periodic_pitch, verify_frames
from melody import notes_from_frames
import worker


class PrecisionTests(unittest.TestCase):
    def test_periodicity_vectors_cover_low_and_high_voice_without_reference(self):
        for hz in [45, 55, 220, 440, 1400, 1800]:
            sample = 0.15 * np.sin(2 * np.pi * hz * np.arange(2048) / 16000)
            candidate = periodic_pitch(sample)
            self.assertIsNotNone(candidate)
            self.assertLess(abs(1200 * math.log2(candidate[0] / hz)), 15)
            self.assertGreater(candidate[1], 0.97)

    def test_wrong_confident_model_is_checked_against_actual_waveform(self):
        audio = 0.15 * np.sin(2 * np.pi * 220 * np.arange(32000) / 16000)
        frames = [{"t": 1.0, "midi": 69.0, "confidence": 0.99, "rms": 0.1}]
        self.assertEqual(verify_frames(frames, audio), 1)
        self.assertAlmostEqual(frames[0]["midi"], 57.0, delta=0.02)
        self.assertEqual(frames[0]["model_midi"], 69.0)
        self.assertEqual(frames[0]["model_confidence"], 0.99)

    def test_ambiguous_integer_period_is_not_forced_into_a_reference_octave(self):
        audio = 0.15 * np.sin(2 * np.pi * 220 * np.arange(32000) / 16000)
        frames = [{"t": 1.0, "midi": 45.0, "confidence": 0.99, "rms": 0.1}]
        self.assertEqual(verify_frames(frames, audio), 0)
        self.assertEqual(frames[0]["midi"], 45.0)

    def test_aperiodic_noise_and_silence_do_not_get_invented_notes(self):
        audio = np.random.default_rng(12).normal(0, 0.08, 32000)
        frames = [{"t": 1.0, "midi": 60.0, "confidence": 0.99, "rms": 0.08}]
        verify_frames(frames, audio)
        self.assertIsNone(frames[0]["midi"])
        self.assertEqual(frames[0]["pitch_source"], "aperiodic")
        quiet = [{"t": 1.0, "midi": None, "confidence": 0.0, "rms": 0.0}]
        self.assertEqual(verify_frames(quiet, np.zeros(32000)), 0)
        self.assertIsNone(quiet[0]["midi"])

    def test_short_confident_ornament_and_long_vibrato_remain_distinct(self):
        pitches = np.r_[np.full(100, 60.0), np.full(6, 62.0), np.full(100, 60.0)]
        notes = notes_from_frames(
            440 * 2 ** ((pitches - 69) / 12),
            np.ones(len(pitches)),
            np.full(len(pitches), 0.1),
            minimum=0.04,
        )
        self.assertEqual([n["midi"] for n in notes], [60, 62, 60])
        self.assertTrue(all("estimatedPitch" in n and "phraseId" in n for n in notes))

    def test_melody_worker_skips_separation_retains_curve_offsets_and_reuses_cache(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "media").mkdir()
            source = root / "input.wav"
            source.write_bytes(b"synthetic")
            request = {
                "operation": "melody",
                "source": {"type": "file"},
                "cache_key": "test",
                "device": "cpu",
                "input_mode": "vocal",
                "analysis_range": {"start": 1.0, "end": 2.0},
            }

            def analyzed(audio, *args, **kwargs):
                return {
                    "notes": [
                        {
                            "start": 0.0,
                            "end": 1.0,
                            "midi": 60,
                            "confidence": 0.99,
                            "generatedBy": "test",
                        }
                    ],
                    "frames": [{"t": 0.0, "midi": 60.0, "confidence": 0.99, "rms": 0.1}],
                    "model": {"name": "test"},
                    "quality": {"lowConfidenceNotes": 0},
                    "elapsedSeconds": 0.1,
                    "device": "cpu",
                    "peakRssBytes": 1234,
                    "peakCudaBytes": None,
                    "smoothing": "test",
                }

            with (
                patch.object(worker, "ROOT", root),
                patch.object(worker, "acquire", return_value=source),
                patch.object(worker, "decode", return_value=np.zeros(64000, dtype=np.float32)),
                patch.object(
                    worker, "versions", return_value={"demucs": "test", "torchcrepe": "test"}
                ),
                patch.object(
                    worker,
                    "separate",
                    side_effect=AssertionError("must not separate vocal-only input"),
                ),
                patch.object(worker, "emit"),
                patch("melody.extract_analysis", side_effect=analyzed) as extract,
                patch.dict(
                    "sys.modules",
                    {"torch": SimpleNamespace(cuda=SimpleNamespace(is_available=lambda: False))},
                ),
            ):
                result = worker.run(request)
                self.assertEqual(result["notes"][0]["start"], 1.0)
                self.assertEqual(result["notes"][0]["end"], 2.0)
                self.assertIsNone(result["instrumental_url"])
                file = root / result["pitch_analysis"]["url"].lstrip("/")
                curve = json.loads(file.read_text(encoding="utf-8"))
                self.assertEqual(curve["frames"][0]["t"], 1.0)
                self.assertEqual(worker.run(request)["metadata"]["cache_hit"], True)
                self.assertEqual(extract.call_count, 1)
                trial_request = {**request, "melody_boundaries": "experimental"}
                trial = worker.run(trial_request)
                self.assertFalse(trial["metadata"].get("cache_hit", False))
                self.assertEqual(extract.call_args.kwargs["boundaries"], "experimental")
                self.assertNotEqual(trial["pitch_analysis"]["url"], result["pitch_analysis"]["url"])
                self.assertTrue(worker.run(trial_request)["metadata"]["cache_hit"])
                self.assertTrue(worker.run(request)["metadata"]["cache_hit"])
                self.assertEqual(extract.call_count, 2)
