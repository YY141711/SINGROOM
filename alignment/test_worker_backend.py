# SPDX-License-Identifier: GPL-3.0-only
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
import numpy as np
import worker


class BackendTests(unittest.TestCase):
    def run_request(self, method, synthetic=False, comparison_fails=False):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            audio = root / "input.wav"
            audio.write_bytes(b"fixture")
            request = {
                "method": method,
                "synthetic": synthetic,
                "lines": [{"text": "歌"}],
                "source": {"type": "file"},
                "cache_key": "test",
                "use_anchors": True,
                "force": True,
            }
            ordinary = [{"matched": False, "words": [{"matched": False}]}]
            alternative = [{"matched": True, "words": [{"matched": True}]}]
            stable = object()
            ctc = object()

            def align(lines, audio, line_backend, word_backend, *args):
                self.assertIs(line_backend, word_backend)
                return alternative if line_backend.backend is ctc else ordinary

            def create_ctc(device):
                if comparison_fails:
                    raise RuntimeError("CTC unavailable")
                return ctc

            with (
                patch.object(worker, "ROOT", root),
                patch.object(worker, "emit"),
                patch.object(worker, "acquire", return_value=audio),
                patch.object(worker, "decode", return_value=np.ones(16000)),
                patch.object(worker, "annotate", return_value=request["lines"]),
                patch.object(worker, "versions", return_value={"pipeline": "test"}),
                patch.object(worker, "Stable", return_value=stable) as make_stable,
                patch.object(worker, "WhisperX", side_effect=create_ctc) as make_ctc,
                patch.object(worker, "align_lines", side_effect=align),
                patch.object(worker.importlib.util, "find_spec", return_value=True),
                patch.dict(
                    "sys.modules",
                    {
                        "torch": SimpleNamespace(
                            set_num_threads=lambda n: None,
                            cuda=SimpleNamespace(is_available=lambda: False),
                        )
                    },
                ),
            ):
                result = worker.run(request)
                return result, make_stable.call_count, make_ctc.call_count

    def test_explicit_ctc_does_not_load_whisper_for_line_alignment(self):
        result, stable, ctc = self.run_request("whisperx")
        self.assertEqual((stable, ctc), (0, 1))
        self.assertEqual(result["metadata"]["method"], "whisperx")

    def test_synthetic_auto_prefers_matched_coverage(self):
        result, stable, ctc = self.run_request("auto", True)
        self.assertEqual((stable, ctc), (1, 1))
        self.assertEqual(result["metadata"]["method"], "whisperx")

    def test_failed_alternative_keeps_original_result_and_reports_error(self):
        result, _, _ = self.run_request("auto", True, True)
        self.assertFalse(result["lines"][0]["matched"])
        self.assertEqual(result["metadata"]["alternative_error"], "CTC unavailable")


if __name__ == "__main__":
    unittest.main()
