# SPDX-License-Identifier: GPL-3.0-only
"""Local forced alignment worker: only supplied lyrics are aligned, never transcribed."""
import hashlib
import importlib.metadata
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time
import traceback
from schema import (
    SCHEMA_VERSION,
    PIPELINE_VERSION,
    annotate,
    alignment_key,
    project_units,
    assign_words,
    timed,
)

APP_ROOT = Path(__file__).resolve().parent.parent
ROOT = Path(
    os.environ.get(
        "SINGROOM_USER_DATA",
        str(
            APP_ROOT.parent
            / ("UserData" if APP_ROOT.name.lower() == "app" else APP_ROOT.name + "-UserData")
        ),
    )
).resolve()
MODELS = ROOT / "models"
for key, directory in {
    "HF_HOME": MODELS / "huggingface",
    "TORCH_HOME": MODELS / "torch",
    "XDG_CACHE_HOME": ROOT / "cache",
    "NLTK_DATA": MODELS / "nltk",
    "TEMP": ROOT / "cache" / "tmp",
    "TMP": ROOT / "cache" / "tmp",
}.items():
    directory.mkdir(parents=True, exist_ok=True)
    os.environ[key] = str(directory)
os.environ["PYTHONUTF8"] = "1"


PROGRESS_CONTEXT = {}


def emit(kind, **data):
    if kind == "progress":
        PROGRESS_CONTEXT.update(data)
    print("@@SINGROOM@@" + json.dumps({"type": kind, **data}, ensure_ascii=False), flush=True)


def save(file, data):
    temp = file.with_suffix(file.suffix + ".tmp")
    temp.write_text(
        json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False), encoding="utf-8"
    )
    temp.replace(file)


def versions():
    result = {
        "pipeline": PIPELINE_VERSION,
        "schema": SCHEMA_VERSION,
        "python": sys.version.split()[0],
    }
    for p in [
        "SudachiPy",
        "SudachiDict-core",
        "stable-ts",
        "openai-whisper",
        "torch",
        "whisperx",
        "demucs",
        "torchcrepe",
        "pesto-pitch",
    ]:
        try:
            result[p] = importlib.metadata.version(p)
        except importlib.metadata.PackageNotFoundError:
            result[p] = None
    return result


def status():
    import torch

    return {
        "gpu_available": torch.cuda.is_available(),
        "gpu_name": torch.cuda.get_device_name(0) if torch.cuda.is_available() else None,
        "melody": bool(importlib.util.find_spec("torchcrepe")),
        "pesto": bool(importlib.util.find_spec("pesto")),
        **{
            "ready": all(
                importlib.util.find_spec(m)
                for m in ["sudachipy", "stable_whisper", "torch", "imageio_ffmpeg"]
            ),
            "tokenizer": bool(importlib.util.find_spec("sudachipy")),
            "whisperx": bool(importlib.util.find_spec("whisperx")),
            "demucs": bool(importlib.util.find_spec("demucs")),
            "versions": versions(),
        },
    }


def ffmpeg():
    import imageio_ffmpeg

    return imageio_ffmpeg.get_ffmpeg_exe()


def decode(file):
    import numpy as np

    run = subprocess.run(
        [
            ffmpeg(),
            "-nostdin",
            "-v",
            "error",
            "-i",
            str(file),
            "-t",
            "1801",
            "-f",
            "f32le",
            "-ac",
            "1",
            "-ar",
            "16000",
            "pipe:1",
        ],
        capture_output=True,
        creationflags=0x08000000 if os.name == "nt" else 0,
        timeout=300,
    )
    if run.returncode:
        raise RuntimeError("音声の読み込みに失敗しました。解析用の歌入り音声を確認してください。")
    audio = np.frombuffer(run.stdout, dtype=np.float32).copy()
    if len(audio) < 1600 or len(audio) > 1800 * 16000:
        raise RuntimeError("解析用音声は0.1秒以上30分以下にしてください。")
    return audio


def acquire(request, directory):
    source = request["source"]
    if source.get("type") != "file":
        raise ValueError("URL content acquisition is disabled")
    file = Path(source["path"]).resolve()
    base = (ROOT / "media").resolve()
    if not file.is_file() or not file.is_relative_to(base):
        raise ValueError("Local media must be inside UserData/media")
    return file


class Budgeted:
    """Duty scheduling between model calls; not a hardware utilization cap."""

    def __init__(self, backend, device, duty=50):
        self.backend, self.device, self.duty = backend, device, duty / 100

    def align(self, audio, units):
        started = time.monotonic()
        try:
            return self.backend.align(audio, units)
        finally:
            if self.device == "cuda":
                import torch

                torch.cuda.synchronize()
            elapsed = time.monotonic() - started
            if not getattr(self.backend, "scheduled_internally", False):
                time.sleep(max(0, elapsed * (1 / self.duty - 1)))


def resource_limits(request, torch, device):
    duty = float(request.get("duty_percent", 50))
    memory = float(request.get("memory_percent", 50))
    if not 10 <= duty <= 100 or not 10 <= memory <= 90:
        raise ValueError("解析負荷の設定範囲を確認してください")
    torch.set_num_threads(max(1, min(4, (os.cpu_count() or 2) // 2)))
    if device == "cuda":
        torch.cuda.set_per_process_memory_fraction(memory / 100)
    return duty


class Stable:
    def __init__(self, model, device, synthetic=False, duty=50):
        self.synthetic = synthetic
        self.device, self.duty, self.scheduled_internally = device, duty / 100, True
        import stable_whisper

        self.model = stable_whisper.load_model(
            model, device=device, download_root=str(MODELS / "whisper")
        )

    def align(self, audio, units):
        if not any(alignment_key(u) for u in units):
            return [None] * len(units)
        previous = time.monotonic()
        stage = PROGRESS_CONTEXT.get("step", "音声との照合")

        def progress(done, total):
            nonlocal previous
            if self.device == "cuda":
                import torch

                torch.cuda.synchronize()
            elapsed = time.monotonic() - previous
            time.sleep(max(0, elapsed * (1 / self.duty - 1)))
            previous = time.monotonic()
            emit(
                "progress",
                step=stage,
                step_percent=max(0, min(100, done / max(total, 0.001) * 100)),
                message=PROGRESS_CONTEXT.get("message", "同期しています"),
            )

        result = self.model.align(
            audio,
            "\n".join(units),
            language="ja",
            original_split=True,
            regroup=False,
            verbose=None,
            progress_callback=progress,
            suppress_silence=not self.synthetic,
            remove_instant_words=False,
            nonspeech_skip=None if self.synthetic else 5,
        )
        if result is None:
            return [None] * len(units)
        raw = result.to_dict()["segments"]
        # Exact original splits provide whole-token boundaries, including repeats.
        if len(raw) == len(units) and all(
            alignment_key(s["text"]) == alignment_key(u) for s, u in zip(raw, units)
        ):
            answer = []
            for s in raw:
                ws = s.get("words", [])
                scores = [w.get("probability") for w in ws]
                valid = timed(s) and scores and all(isinstance(x, (float, int)) for x in scores)
                answer.append(
                    {
                        "start": s["start"],
                        "end": s["end"],
                        "confidence": sum(scores) / len(scores),
                        "timing_resolution": "forced_token",
                    }
                    if valid
                    else None
                )
            return answer
        return project_units(units, [w for s in raw for w in s.get("words", [])])


class WhisperX:
    def __init__(self, device):
        if not importlib.util.find_spec("whisperx"):
            raise RuntimeError(
                "WhisperXは未導入です。setup-alignment.cmd whisperx を実行するかAutoを選択してください。"
            )
        import whisperx

        self.module, self.device = whisperx, device
        self.model, self.metadata = whisperx.load_align_model(
            language_code="ja",
            device=device,
            model_name="jonatasgrosman/wav2vec2-large-xlsr-53-japanese",
            model_dir=str(MODELS / "whisperx"),
        )

    def align(self, audio, units):
        result = self.module.align(
            [{"start": 0.0, "end": len(audio) / 16000, "text": "".join(units)}],
            self.model,
            self.metadata,
            audio,
            self.device,
            return_char_alignments=True,
        )
        chars = [c for s in result["segments"] for c in s.get("chars", [])]
        return project_units(units, [{**c, "word": c.get("char", "")} for c in chars])


def separate(file, directory, device):
    if not importlib.util.find_spec("demucs"):
        raise RuntimeError(
            "ボーカル分離には追加パッケージが必要です。setup-alignment.cmd demucs を実行してください。"
        )
    target = directory / "vocals.wav"
    # Input fingerprint is checked by caller before reusing separated audio.
    if target.exists() and (directory / "instrumental.wav").exists():
        return target
    # Decode with our bundled FFmpeg first; Demucs on Windows can then read WAV
    # through soundfile without requiring ffmpeg/ffprobe on the system PATH.
    decoded = directory / "separation-input.wav"
    conversion = subprocess.run(
        [
            ffmpeg(),
            "-nostdin",
            "-y",
            "-v",
            "error",
            "-i",
            str(file),
            "-t",
            "1800",
            "-ac",
            "2",
            "-ar",
            "44100",
            "-c:a",
            "pcm_s16le",
            str(decoded),
        ],
        capture_output=True,
        timeout=300,
        creationflags=0x08000000 if os.name == "nt" else 0,
    )
    if conversion.returncode:
        raise RuntimeError("ボーカル分離用音声の変換に失敗しました")
    run = subprocess.run(
        [
            sys.executable,
            "-m",
            "demucs",
            "--two-stems=vocals",
            "--clip-mode",
            "clamp",
            "-n",
            "htdemucs",
            "-d",
            device,
            "-o",
            str(directory / "separation"),
            str(decoded),
        ],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=3600,
        creationflags=0x08000000 if os.name == "nt" else 0,
    )
    if run.returncode:
        raise RuntimeError("ボーカル分離に失敗しました: " + run.stderr[-700:])
    candidates = list((directory / "separation").glob("htdemucs/*/vocals.wav"))
    if not candidates:
        raise RuntimeError("分離したボーカルが見つかりません")
    inst = candidates[0].with_name("no_vocals.wav")
    if not inst.exists():
        raise RuntimeError("分離した伴奏が見つかりません")
    shutil.copyfile(candidates[0], target)
    shutil.copyfile(inst, directory / "instrumental.wav")
    return target


def clean_separated_vocal(raw, directory):
    from accompaniment_leak import clean_file

    clean = directory / "vocals-clean.wav"
    if clean.is_file():
        return clean
    if clean_file(raw, directory / "instrumental.wav", clean):
        return clean
    return raw


def align_lines(lines, audio, stable, backend, threshold, use_anchors, emit_progress=True):
    import copy
    import numpy as np

    result = copy.deepcopy(lines)
    if any(line.get("kind") == "interlude" for line in lines):
        active = [line for line in lines if line.get("kind") != "interlude"]
        aligned = iter(
            align_lines(active, audio, stable, backend, threshold, use_anchors, emit_progress)
            if active
            else []
        )
        for i, line in enumerate(result):
            if line.get("kind") != "interlude":
                result[i] = next(aligned)
            else:
                line["words"] = []
                line.update(
                    matched=timed(line),
                    status="manual" if timed(line) else "unmatched",
                    timing_source="manual",
                    confidence=None,
                )
        return result
    duration = len(audio) / 16000
    windows = [None] * len(lines)
    if use_anchors:
        for i, line in enumerate(lines):
            if timed(line) and line["start"] < duration:
                end = min(line["end"], duration)
                if i + 1 < len(lines) and timed(lines[i + 1]):
                    end = min(end, lines[i + 1]["start"])
                if end > line["start"]:
                    windows[i] = (line["start"], end)
    else:
        if emit_progress:
            emit(
                "progress",
                percent=25,
                step="行位置の推定",
                step_percent=None,
                message="取得済み歌詞から行位置を推定しています（文字起こしは行いません）",
            )
        line_backend = stable
        if isinstance(getattr(stable, "backend", None), WhisperX) and stable.device == "cuda":
            if emit_progress:
                emit(
                    "progress",
                    percent=25,
                    step="行位置の推定（CPU）",
                    step_percent=None,
                    message="曲全体のCTC照合はGPUの連続負荷を避けCPUで行います",
                )
            line_backend = Budgeted(WhisperX("cpu"), "cpu", stable.duty * 100)
        spans = line_backend.align(
            audio, ["".join(w["alignment_text"] for w in line["words"]) for line in lines]
        )
        del line_backend
        previous = 0
        for i, span in enumerate(spans):
            if span and span["confidence"] >= threshold and span["start"] >= previous - 0.02:
                windows[i] = (max(0, span["start"] - 0.35), min(duration, span["end"] + 0.35))
                previous = span["end"]
    for i, (line, window) in enumerate(zip(result, windows)):
        if emit_progress:
            emit(
                "progress",
                percent=35 + int(60 * i / max(1, len(result))),
                step=f"単語の同期 {i+1}/{len(result)}",
                step_percent=0,
                message=f"行内の単語を同期しています {i+1}/{len(result)}",
            )
        line["anchor"] = (
            {"start": lines[i].get("start"), "end": lines[i].get("end")} if use_anchors else None
        )
        if not window:
            line.update(
                start=None,
                end=None,
                matched=False,
                status="unmatched",
                confidence=None,
                reason="line_not_located",
            )
            continue
        start, end = window
        clip = audio[int(start * 16000) : int(end * 16000)]
        line.update(start=start, end=end)
        if not len(clip) or float(np.sqrt(np.mean(clip**2))) < 0.0001:
            line.update(
                start=None,
                end=None,
                matched=False,
                status="unmatched",
                confidence=0,
                reason="silence",
            )
            continue
        indexes = [j for j, w in enumerate(line["words"]) if w["alignment_text"]]
        try:
            lexical = backend.align(clip, [line["words"][j]["alignment_text"] for j in indexes])
            spans = [None] * len(line["words"])
            for j, span in zip(indexes, lexical):
                spans[j] = span
            assign_words(line, spans, start, threshold, end)
            if not use_anchors and line["matched"]:
                accepted = [w for w in line["words"] if w["matched"]]
                line["start"] = max(start, min(w["start"] for w in accepted) - 0.15)
                line["end"] = min(end, max(w["end"] for w in accepted) + 0.15)
        except Exception as exc:
            if "out of memory" in str(exc).lower():
                raise
            line.update(
                start=None,
                end=None,
                matched=False,
                status="unmatched",
                confidence=None,
                reason="line_alignment_failed",
                error=str(exc)[:200],
            )
    return result


def publish_audio(file, prefix="vocals"):
    with open(file, "rb") as f:
        digest = hashlib.file_digest(f, "sha256").hexdigest()
    name = prefix + "-" + digest[:24] + ".wav"
    target = ROOT / "media" / name
    if not target.exists():
        shutil.copyfile(file, target)
    return "/media/" + name


def run(request):
    operation = request.get("operation", "align")
    if operation == "status":
        return status()
    if operation in ("separate", "melody"):
        import torch

        estimator = request.get("melody_engine", "torchcrepe")
        input_mode = request.get("input_mode", "separate")
        should_separate = operation == "separate" or input_mode == "separate"
        checkpoint, checkpoint_sha = None, None
        if operation == "melody" and estimator == "pesto":
            from pesto_backend import registered_checkpoint

            try:
                checkpoint, checkpoint_sha = registered_checkpoint(ROOT)
            except (OSError, ValueError) as error:
                raise RuntimeError(
                    "採点ページでPESTOの導入・モデル登録を確認してください: " + str(error)
                ) from error

        from accompaniment_leak import REVISION as LEAK_REVISION
        from f0_validation import REVISION as F0_REVISION
        from melody import BOUNDARY_REVISIONS, extract_analysis, midi_bytes

        boundaries = request.get("melody_boundaries", "standard")
        boundary_revision = BOUNDARY_REVISIONS[boundaries]
        directory = ROOT / "cache" / request["cache_key"]
        directory.mkdir(parents=True, exist_ok=True)
        source = acquire(request, directory)
        with open(source, "rb") as f:
            digest = hashlib.file_digest(f, "sha256").hexdigest()
        revision = versions()
        identity = json.dumps(
            {
                "audio": digest,
                "pipeline": PIPELINE_VERSION,
                "demucs": revision["demucs"],
                "model": "htdemucs" if should_separate else "none",
                "accompaniment_leak": LEAK_REVISION if should_separate else None,
                "lead_focus": bool(request.get("lead_focus")),
                "lead_version": "mid-side-1",
            },
            sort_keys=True,
        )
        entry = directory / ("vocal-" + hashlib.sha256(identity.encode()).hexdigest()[:24])
        entry.mkdir(exist_ok=True)
        melody_key = hashlib.sha256(
            json.dumps(
                {
                    "identity": identity,
                    "threshold": request.get("threshold", 0.35),
                    "torchcrepe": revision["torchcrepe"],
                    "pesto-pitch": revision.get("pesto-pitch"),
                    "checkpoint_sha": checkpoint_sha,
                    "melody_engine": estimator,
                    "input_mode": input_mode,
                    "compare_original": bool(request.get("compare_original")),
                    "melody_smoothing": boundary_revision,
                    "f0_validation": F0_REVISION,
                    "confidence_definition": "supported-fraction-1",
                    "analysis_range": request.get("analysis_range"),
                },
                sort_keys=True,
            ).encode()
        ).hexdigest()[:24]
        record = entry / ("melody-" + melody_key + ".json")
        if operation == "melody" and record.exists() and not request.get("force"):
            result = json.loads(record.read_text(encoding="utf-8"))
            if all(
                (ROOT / url.lstrip("/")).is_file()
                for url in [
                    result["midi_url"],
                    result["vocals_url"],
                    result["pitch_analysis"]["url"],
                    *([result["instrumental_url"]] if result.get("instrumental_url") else []),
                    *(
                        [
                            result["alternative"]["pitch_analysis"]["url"],
                            result["alternative"]["midi_url"],
                        ]
                        if result.get("alternative")
                        else []
                    ),
                ]
            ):
                result["metadata"]["cache_hit"] = True
                return result
        device = "cuda" if request.get("device") != "cpu" and torch.cuda.is_available() else "cpu"
        emit("progress", percent=15, message="ボーカルを分離しています: " + device)
        try:
            vocals = separate(source, entry, device) if should_separate else source
        except RuntimeError:
            if device != "cuda":
                raise
            device = "cpu"
            emit("progress", percent=15, message="GPU分離に失敗したためCPUで再試行します")
            vocals = separate(source, entry, device)
        original_vocals = vocals
        if should_separate:
            emit("progress", percent=35, message="分離音に残った伴奏を照合しています")
            vocals = clean_separated_vocal(vocals, entry)
        leakage_applied = vocals != original_vocals
        if not should_separate:
            import wave
            import numpy as np

            decoded = decode(source)
            vocals = entry / "analysis-input.wav"
            with wave.open(str(vocals), "wb") as target:
                target.setnchannels(1)
                target.setsampwidth(2)
                target.setframerate(16000)
                target.writeframes((np.clip(decoded, -1, 1) * 32767).astype("<i2").tobytes())
            original_vocals = vocals
        lead_applied = False
        if request.get("lead_focus") and input_mode != "original":
            from lead import focus_file

            focused = entry / "lead-focused.wav"
            emit(
                "progress",
                percent=40,
                message="左右に広がったコーラスを抑えています（中央のコーラスは残る場合があります）",
            )
            lead_applied = focus_file(vocals, focused)
            if not lead_applied:
                emit(
                    "progress",
                    percent=42,
                    message="モノラルのため左右のコーラス抑制は適用できません。元の分離音を使用します",
                )
            vocals = focused
        url = publish_audio(vocals)
        instrumental_url = (
            publish_audio(entry / "instrumental.wav", "inst") if should_separate else None
        )
        if operation == "separate":
            return {
                "vocals_url": url,
                "instrumental_url": instrumental_url,
                "original_vocals_url": publish_audio(original_vocals),
                "device": device,
                "metadata": {
                    **versions(),
                    "lead_focus": bool(request.get("lead_focus")),
                    "lead_applied": lead_applied,
                    "accompaniment_leak_reduction": LEAK_REVISION if leakage_applied else None,
                },
            }
        if not importlib.util.find_spec("torchcrepe" if estimator == "torchcrepe" else "pesto"):
            raise RuntimeError("メロディ解析方式の追加セットアップを確認してください: " + estimator)
        audio = decode(vocals)
        analysis_range = request.get("analysis_range")
        offset = analysis_range["start"] if analysis_range else 0
        if analysis_range:
            if analysis_range["end"] > len(audio) / 16000 + 0.1:
                raise RuntimeError("再解析の区間が音源の長さを超えています")
            audio = audio[round(offset * 16000) : round(analysis_range["end"] * 16000)]
        try:
            measured = extract_analysis(
                audio,
                device,
                float(request.get("threshold", 0.35)),
                emit,
                estimator,
                checkpoint,
                checkpoint_sha,
                boundaries=boundaries,
            )
        except RuntimeError:
            if device != "cuda":
                raise
            device = "cpu"
            measured = extract_analysis(
                audio,
                device,
                float(request.get("threshold", 0.35)),
                emit,
                estimator,
                checkpoint,
                checkpoint_sha,
                boundaries=boundaries,
            )
        notes = measured["notes"]
        if not notes:
            raise RuntimeError(
                "メロディを検出できません。歌入り音声・分離結果・音程検出しきい値を確認してください。"
            )

        def publish_reference(analysis, suffix=""):
            settings = {
                "estimator": estimator,
                "input_mode": input_mode,
                "threshold": request.get("threshold", 0.35),
                "analysis_range": analysis_range,
                "lead_focus": bool(request.get("lead_focus")),
                "f0_validation": F0_REVISION,
                "accompaniment_leak_reduction": LEAK_REVISION if leakage_applied and not suffix else None,
                "confidence_definition": "supported-fraction-1",
                "minimum_note_seconds": 0.04,
                "transition_seconds": 0.05,
                "median_radius_seconds": 0.025,
                **({"melody_boundaries": boundaries} if boundaries != "standard" else {}),
            }
            if offset:
                for note in analysis["notes"]:
                    note["start"] += offset
                    note["end"] += offset
                for frame in analysis["frames"]:
                    frame["t"] += offset
            if analysis_range:
                for note in analysis["notes"]:
                    note["end"] = min(note["end"], analysis_range["end"])
                analysis["notes"] = [n for n in analysis["notes"] if n["end"] > n["start"]]
                analysis["frames"] = [
                    f for f in analysis["frames"] if f["t"] < analysis_range["end"]
                ]
            identity = melody_key + suffix
            midi_name = "melody-" + identity + ".mid"
            curve_name = "pitch-" + identity + ".json"
            (ROOT / "media" / midi_name).write_bytes(midi_bytes(analysis["notes"]))
            save(
                ROOT / "media" / curve_name,
                {
                    "format": "SINGROOM-F0-LOCAL",
                    "version": 1,
                    "frames": analysis["frames"],
                    "model": analysis["model"],
                    "audio_sha256": digest,
                    "smoothing": analysis["smoothing"],
                    "settings": settings,
                },
            )
            return {
                "notes": analysis["notes"],
                "analysis_range": analysis_range,
                "midi_url": "/media/" + midi_name,
                "pitch_analysis": {
                    "url": "/media/" + curve_name,
                    "model": analysis["model"],
                    "quality": analysis["quality"],
                    "elapsedSeconds": analysis["elapsedSeconds"],
                    "peakRssBytes": analysis["peakRssBytes"],
                    "peakCudaBytes": analysis["peakCudaBytes"],
                    "audio_sha256": digest,
                    "smoothing": analysis["smoothing"],
                    "settings": settings,
                },
            }

        reference = publish_reference(measured)
        alternative = None
        alternative_error = None
        if request.get("compare_original") and should_separate:
            emit(
                "progress",
                percent=92,
                message="元音源でも解析して比較候補を作っています（平均化はしません）",
            )
            try:
                original_audio = decode(source)
                if analysis_range:
                    original_audio = original_audio[
                        round(offset * 16000) : round(analysis_range["end"] * 16000)
                    ]
                other = extract_analysis(
                    original_audio,
                    device,
                    float(request.get("threshold", 0.35)),
                    lambda *args, **kwargs: None,
                    estimator,
                    checkpoint,
                    checkpoint_sha,
                    boundaries=boundaries,
                )
                if other["notes"]:
                    alternative = publish_reference(other, "-original")
            except Exception as error:
                alternative_error = str(error)[-800:]
        result = {
            **reference,
            "alternative": alternative,
            "input_mode": input_mode,
            "has_separated_vocals": should_separate or input_mode == "vocal",
            "vocals_url": url,
            "instrumental_url": instrumental_url,
            "original_vocals_url": publish_audio(original_vocals),
            "device": measured["device"],
            "metadata": {
                **revision,
                "lead_applied": lead_applied,
                "accompaniment_leak_reduction": LEAK_REVISION if leakage_applied else None,
                "lead_focus": bool(request.get("lead_focus")),
                "cache_hit": False,
                "model": measured["model"],
                "quality": measured["quality"],
                "alternative_error": alternative_error,
                "melody_smoothing": boundary_revision,
                "audio_sha256": digest,
            },
        }
        save(record, result)
        return result
    lines = annotate(request["lines"])
    if not lines:
        raise RuntimeError("先に歌詞を取得または入力してください。")
    if operation == "tokenize":
        return {"schema_version": SCHEMA_VERSION, "lines": lines, "metadata": versions()}
    directory = ROOT / "cache" / request["cache_key"]
    directory.mkdir(parents=True, exist_ok=True)
    emit("progress", percent=5, message="歌詞をSudachiPyで解析しています")
    file = acquire(request, directory)
    with open(file, "rb") as stream:
        audio_hash = hashlib.file_digest(stream, "sha256").hexdigest()
    if request["source"]["type"] == "file":
        directory = ROOT / "cache" / ("local-" + audio_hash[:24])
        directory.mkdir(parents=True, exist_ok=True)
    identity = {k: v for k, v in request.items() if k not in ("force", "source", "cache_key")}
    identity.update(audio_hash=audio_hash, versions=versions())
    if request.get("use_vocal_separation"):
        from accompaniment_leak import REVISION as LEAK_REVISION

        identity["accompaniment_leak_reduction"] = LEAK_REVISION
    fingerprint = hashlib.sha256(
        json.dumps(identity, sort_keys=True, ensure_ascii=False).encode()
    ).hexdigest()
    entry = directory / fingerprint[:24]
    entry.mkdir(exist_ok=True)
    if (entry / "aligned.json").exists() and not request.get("force"):
        result = json.loads((entry / "aligned.json").read_text(encoding="utf-8"))
        result["metadata"]["cache_hit"] = True
        return result
    save(directory / "lyrics.json", {"schema_version": SCHEMA_VERSION, "lines": lines})
    emit("progress", percent=12, message="解析用音声を読み込んでいます")
    audio = decode(file)
    import torch

    device = "cuda" if request.get("device") != "cpu" and torch.cuda.is_available() else "cpu"
    duty = resource_limits(request, torch, device)
    emit(
        "progress",
        percent=18,
        message="同期モデルを読み込んでいます（初回はモデルを取得）: " + device,
    )
    method = request.get("method", "auto")
    # CTC is an alternative for synthetic voices; never require a Whisper model
    # before explicit WhisperX alignment, including the whole-song line pass.
    factory = (
        (lambda d: WhisperX(d))
        if method == "whisperx"
        else (
            lambda d: Stable(request.get("model", "base"), d, request.get("synthetic", False), duty)
        )
    )
    try:
        stable = factory(device)
    except RuntimeError:
        if device != "cuda":
            raise
        device = "cpu"
        emit("progress", percent=18, message="GPUを使用できないためCPUへ切り替えます")
        stable = factory(device)
    stable = Budgeted(stable, device, duty)
    backend = stable
    threshold = float(request.get("threshold", 0.35))
    source_kind = request.get("audio_variant", "original")
    if request.get("use_vocal_separation"):
        emit("progress", percent=22, message="ボーカルを分離しています")
        # Different audio has a different entry, so vocals cannot become stale.
        vocal_file = separate(file, entry, device)
        vocal_file = clean_separated_vocal(vocal_file, entry)
        vocal_audio = decode(vocal_file)
        result = align_lines(
            lines, vocal_audio, stable, backend, threshold, request.get("use_anchors", False)
        )
        source_kind = "vocals"
        if request.get("compare_original"):
            emit("progress", percent=30, message="原曲側の同期結果と比較しています")
            original = align_lines(
                lines, audio, stable, backend, threshold, request.get("use_anchors", False)
            )
            metric = lambda items: sum((c.get("confidence") or 0) for c in items) / max(
                1, len(items)
            )
            if metric(original) > metric(result):
                result, source_kind = original, "original"
    else:
        try:
            result = align_lines(
                lines, audio, stable, backend, threshold, request.get("use_anchors", False)
            )
        except RuntimeError as exc:
            if device != "cuda" or "out of memory" not in str(exc).lower():
                raise
            del stable, backend
            torch.cuda.empty_cache()
            device = "cpu"
            emit(
                "progress",
                percent=35,
                step="CPUで再試行",
                message="GPUメモリ上限に達したためCPUで同期を再試行します",
            )
            stable = Budgeted(factory(device), device, duty)
            backend = stable
            result = align_lines(
                lines, audio, stable, backend, threshold, request.get("use_anchors", False)
            )
    comparison_error = None
    if method == "auto" and request.get("synthetic") and importlib.util.find_spec("whisperx"):
        emit(
            "progress",
            percent=92,
            message="合成歌声を日本語CTCモデルでも同期し、未一致を比較しています",
        )
        try:
            del stable, backend
            if device == "cuda":
                torch.cuda.empty_cache()
            alternative = Budgeted(WhisperX(device), device, duty)
            selected_audio = vocal_audio if source_kind == "vocals" else audio
            candidate = align_lines(
                lines,
                selected_audio,
                alternative,
                alternative,
                threshold,
                request.get("use_anchors", False),
                False,
            )
            # Scores from distinct models are not calibrated probabilities.
            # Prefer coverage, not an inflated cross-model confidence average.
            coverage = lambda items: sum(
                w.get("matched", False) for line in items for w in line.get("words", [])
            )
            if coverage(candidate) > coverage(result):
                result = candidate
                method = "whisperx"
        except Exception as exc:
            comparison_error = str(exc)[:300]
            emit(
                "progress",
                percent=94,
                message="CTC比較を実行できませんでした。元の同期結果を保持します: "
                + comparison_error,
            )
    metadata = {
        **versions(),
        "fingerprint": fingerprint,
        "audio_sha256": audio_hash,
        "method": "stable-ts" if method == "auto" else method,
        "model": request.get("model", "base"),
        "device": device,
        "audio_variant": source_kind,
        "use_anchors": request.get("use_anchors", False),
        "threshold": threshold,
        "confidence_kind": "model_alignment_score_not_calibrated_probability",
        "whole_song_ctc_device": (
            "cpu"
            if device == "cuda" and not request.get("use_anchors") and method == "whisperx"
            else device
        ),
        "duty_percent": request.get("duty_percent", 50),
        "memory_percent": request.get("memory_percent", 50),
        "alternative_error": comparison_error,
        "cache_hit": False,
        "created_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }
    output = {
        "schema_version": SCHEMA_VERSION,
        "lines": result,
        "metadata": metadata,
        "vocals_url": publish_audio(vocal_file) if request.get("use_vocal_separation") else None,
    }
    emit(
        "progress",
        percent=99,
        step="JSON保存",
        step_percent=100,
        message="同期結果を保存しています",
    )
    save(entry / "aligned.json", output)
    save(entry / "metadata.json", metadata)
    save(directory / "aligned.json", output)
    save(directory / "metadata.json", metadata)
    return output


if __name__ == "__main__":
    try:
        request = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
        result = run(request)
        save(Path(sys.argv[2]), result)
        emit("done", percent=100, message="解析が完了しました")
    except Exception as exc:
        emit("error", message=str(exc))
        traceback.print_exc(file=sys.stderr)
        sys.exit(1)
