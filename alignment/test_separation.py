# SPDX-License-Identifier: GPL-3.0-only
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
import worker


class SeparationTests(unittest.TestCase):
    def test_separation_preserves_both_stems_and_repairs_old_single_stem_cache(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root / "vocals.wav").write_bytes(b"old vocals")

            def run(cmd, **kwargs):
                if "demucs" in cmd:
                    stems = root / "separation/htdemucs/separation-input"
                    stems.mkdir(parents=True)
                    (stems / "vocals.wav").write_bytes(b"new vocals")
                    (stems / "no_vocals.wav").write_bytes(b"instrumental")
                return SimpleNamespace(returncode=0, stderr="")

            with (
                patch.object(worker.importlib.util, "find_spec", return_value=True),
                patch.object(worker, "ffmpeg", return_value="ffmpeg"),
                patch.object(worker.subprocess, "run", side_effect=run) as process,
            ):
                vocal = worker.separate(root / "source.wav", root, "cpu")
                self.assertEqual(vocal.read_bytes(), b"new vocals")
                self.assertEqual((root / "instrumental.wav").read_bytes(), b"instrumental")
                self.assertEqual(process.call_count, 2)
                worker.separate(root / "source.wav", root, "cpu")
                self.assertEqual(process.call_count, 2)

    def test_separate_operation_publishes_vocal_and_instrumental_urls(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root / "media").mkdir()
            source = root / "source.wav"
            source.write_bytes(b"original")

            def stems(file, directory, device):
                (directory / "vocals.wav").write_bytes(b"vocal")
                (directory / "instrumental.wav").write_bytes(b"inst")
                return directory / "vocals.wav"

            request = {
                "operation": "separate",
                "source": {"type": "file"},
                "cache_key": "test",
                "device": "cpu",
            }
            with (
                patch.object(worker, "ROOT", root),
                patch.object(worker, "acquire", return_value=source),
                patch.object(worker, "emit"),
                patch.object(
                    worker, "versions", return_value={"demucs": "test", "torchcrepe": "test"}
                ),
                patch.object(worker, "separate", side_effect=stems),
                patch.object(worker, "clean_separated_vocal", side_effect=lambda vocal, _: vocal),
                patch.dict(
                    "sys.modules",
                    {"torch": SimpleNamespace(cuda=SimpleNamespace(is_available=lambda: False))},
                ),
            ):
                result = worker.run(request)
                self.assertEqual((root / result["vocals_url"].lstrip("/")).read_bytes(), b"vocal")
                self.assertEqual(
                    (root / result["instrumental_url"].lstrip("/")).read_bytes(), b"inst"
                )
                self.assertTrue(result["instrumental_url"].startswith("/media/inst-"))


if __name__ == "__main__":
    unittest.main()
