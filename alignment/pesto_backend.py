# SPDX-License-Identifier: GPL-3.0-only
"""Optional PESTO adapter. No downloads or default model loading at import time."""
import hashlib
import math
import time
from pathlib import Path
import json


def registered_checkpoint(root):
    directory = Path(root) / "models" / "ai-scoring"
    if directory.is_symlink() or directory.resolve() != directory.absolute():
        raise ValueError("Invalid registered model directory")
    file, metadata = directory / "model.ckpt", directory / "metadata.json"
    if file.is_symlink() or metadata.is_symlink():
        raise ValueError("Linked AI model is not allowed")
    info = json.loads(metadata.read_text(encoding="utf-8"))
    if info.get("approved") is not True:
        raise ValueError("Register a trusted PESTO model on the scoring page first")
    return validate_checkpoint(file, info.get("sha256", "")), info["sha256"]


def validate_checkpoint(checkpoint, expected_sha256):
    file = Path(checkpoint)
    if not file.is_file() or len(expected_sha256) != 64:
        raise ValueError("A trusted local checkpoint and its SHA-256 are required")
    digest = hashlib.sha256()
    with file.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    if digest.hexdigest() != expected_sha256.lower():
        raise ValueError("Checkpoint SHA-256 mismatch")
    return str(file.resolve())


def pitch_frames(frequencies, confidence, hop_seconds=0.02):
    if len(frequencies) != len(confidence) or hop_seconds <= 0:
        raise ValueError("Invalid pitch output")
    result = []
    for index, (frequency, certainty) in enumerate(zip(frequencies, confidence)):
        frequency, certainty = float(frequency), float(certainty)
        if not math.isfinite(certainty) or not 0 <= certainty <= 1:
            raise ValueError("Invalid confidence")
        result.append(
            {
                "t": index * hop_seconds,
                "midi": (
                    69 + 12 * math.log2(frequency / 440)
                    if math.isfinite(frequency) and frequency > 0
                    else None
                ),
                "confidence": certainty,
            }
        )
    return result


def infer(
    audio, sample_rate, checkpoint, expected_sha256, device="cpu", progress=None, max_seconds=600
):
    """audio is mono PCM. Only an explicitly verified, user-installed model is used."""
    local_model = validate_checkpoint(checkpoint, expected_sha256)
    if device not in ("cpu", "auto", "cuda"):
        raise ValueError("Unknown inference device")
    import torch
    import pesto

    if sample_rate != 16000 or len(audio) == 0 or len(audio) > sample_rate * max_seconds:
        raise ValueError("Empty audio")
    selected = "cuda" if device != "cpu" and torch.cuda.is_available() else "cpu"
    started = time.perf_counter()
    torch.set_num_threads(min(2, torch.get_num_threads()))

    def predict(target):
        if target == "cuda":
            torch.cuda.set_per_process_memory_fraction(0.5)
        model = pesto.load_model(local_model, step_size=20.0, sampling_rate=sample_rate)
        model = model.to(target)
        frames = []
        hop = float(model.hop_size) / 1000
        chunk_size, context = sample_rate * 8, int(sample_rate * 0.2)
        for first in range(0, len(audio), chunk_size):
            last = min(len(audio), first + chunk_size)
            left, right = max(0, first - context), min(len(audio), last + context)
            tensor = torch.as_tensor(audio[left:right], dtype=torch.float32, device=target)
            # CQT reflection padding needs context even for very short recordings.
            if tensor.numel() < sample_rate * 2:
                tensor = torch.nn.functional.pad(tensor, (0, sample_rate * 2 - tensor.numel()))
            with torch.inference_mode():
                values = model(
                    tensor, sr=sample_rate, convert_to_freq=True, return_activations=False
                )
            frequency, certainty = [
                value.detach().cpu().reshape(-1).tolist() for value in values[:2]
            ]
            for frame in pitch_frames(frequency, certainty, hop):
                frame["t"] += left / sample_rate
                if first / sample_rate <= frame["t"] < last / sample_rate:
                    if not frames or frame["t"] > frames[-1]["t"]:
                        frames.append(frame)
            if progress:
                progress(last / len(audio))
            del values, tensor
            time.sleep(0.03)
        return frames

    try:
        frames = predict(selected)
    except (torch.cuda.OutOfMemoryError, RuntimeError):
        if selected == "cpu":
            raise
        torch.cuda.empty_cache()
        selected = "cpu"
        frames = predict(selected)
    elapsed = time.perf_counter() - started
    return {
        "frames": frames,
        "device": selected,
        "model": {"name": "PESTO", "version": "2.0.1", "checkpoint_sha256": expected_sha256},
        "elapsed_seconds": elapsed,
        "rtf": elapsed / (len(audio) / sample_rate),
    }
