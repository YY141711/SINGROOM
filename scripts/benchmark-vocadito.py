# SPDX-License-Identifier: GPL-3.0-only
"""Replay a pinned public corpus through the v3.7 singing and note paths (offline)."""
import argparse
import csv
import hashlib
import io
import json
import math
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
import zipfile

import imageio_ffmpeg
import numpy as np
from scipy.signal import lfilter
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import maximum_bipartite_matching
import torch

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP / "alignment"))
from melody import extract_analysis, midi_bytes, notes_from_frames


def decode(wav, rate):
    cmd = [
        imageio_ffmpeg.get_ffmpeg_exe(),
        "-v",
        "error",
        "-i",
        "pipe:0",
        "-ac",
        "1",
        "-ar",
        str(rate),
        "-f",
        "f32le",
        "pipe:1",
    ]
    return np.frombuffer(
        subprocess.run(cmd, input=wav, capture_output=True, check=True).stdout, dtype="<f4"
    )


def filter_capture(pcm):
    # Web Audio lowpass/highpass Q is in dB. Reproduce the two capture biquads.
    for hz, highpass in [(35, True), (4500, False)]:
        w = 2 * math.pi * hz / 48000
        c = math.cos(w)
        alpha = math.sin(w) / (2 * 10 ** (0.707 / 20))
        gain = (1 + c if highpass else 1 - c) / 2
        pcm = lfilter(
            [gain, (-2 if highpass else 2) * gain, gain], [1 + alpha, -2 * c, 1 - alpha], pcm
        )
    return pcm.astype("<f4")


def at_times(f0, times):
    right = np.clip(np.searchsorted(f0[:, 0], times), 1, len(f0) - 1)
    nearest = np.where(times - f0[right - 1, 0] <= f0[right, 0] - times, right - 1, right)
    return np.where((times >= 0) & (times <= f0[-1, 0]), f0[nearest, 1], 0)


def note_match(pred, reference, onset_tolerance=0.10, offset_tolerance=0.15):
    edges = [
        [
            p["midi"] == r["midi"]
            and abs(p["start"] - r["start"]) <= onset_tolerance
            and abs(p["end"] - r["end"]) <= offset_tolerance
            for r in reference
        ]
        for p in pred
    ]
    hits = (
        sum(maximum_bipartite_matching(csr_matrix(edges), perm_type="column") >= 0)
        if pred and reference
        else 0
    )
    return {"hits": int(hits), "pred": len(pred), "ref": len(reference)}


def load_csv(archive, name):
    return np.loadtxt(io.BytesIO(archive.read(name)), delimiter=",")


def save_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, allow_nan=False), encoding="utf-8")


def references(archive, name):
    refs = {}
    for annotator in ["A1", "A2"]:
        rows = load_csv(archive, f"Annotations/Notes/{name}_notes{annotator}.csv")
        refs[annotator] = [
            {"start": t, "end": t + duration, "midi": round(69 + 12 * math.log2(hz / 440))}
            for t, hz, duration in rows
        ]
    return refs


def measure_ai(archive, track, out, node, model_root):
    from ai_scoring_worker import main as analyze_recording
    from pesto_backend import registered_checkpoint

    checkpoint, sha = registered_checkpoint(model_root.resolve())
    if sha != "16c32e06ddd950e3e4866dfa3c7f8a87c4988f8adf43e57977b189f031f26f3e":
        raise ValueError("This baseline uses the official, pinned PESTO checkpoint")
    name = f"vocadito_{track}"
    with TemporaryDirectory(dir=out) as temp:
        temp = Path(temp)
        wav = archive.read(f"Audio/{name}.wav")
        filter_capture(decode(wav, 48000)).tofile(temp / "mic.f32")
        save_json(temp / "refs.json", references(archive, name))
        runner = APP / "scripts/replay-vocal-ai.mjs"
        subprocess.run([node, runner, "record", temp], check=True)
        save_json(
            temp / "request.json",
            {
                "checkpoint": checkpoint,
                "sha256": sha,
                "audio": str(temp / "mic.wav"),
                "output": str(temp / "analysis.json"),
                "device": "cpu",
            },
        )
        analyze_recording(temp / "request.json")
        subprocess.run([node, runner, "score", temp, out / f"{name}.json"], check=True)


def measure(archive, track, out, node):
    name = f"vocadito_{track}"
    wav = archive.read(f"Audio/{name}.wav")
    f0 = load_csv(archive, f"Annotations/F0/{name}_f0.csv")
    refs = references(archive, name)
    # Vocal-only worker first materializes mono 16-bit PCM.
    audio = (np.clip(decode(wav, 16000), -1, 1) * 32767).astype("<i2").astype("float32") / 32768
    np.random.seed(track)  # torchcrepe 0.0.24 uses scipy.stats for pitch-bin dither.
    torch.manual_seed(track)

    def progress(stage, *, message, **kwargs):
        print(name, stage, kwargs.get("percent"), flush=True)

    analysis = extract_analysis(audio, "cpu", 0.35, progress)
    notes = analysis["notes"]
    (out / f"{name}.mid").write_bytes(midi_bytes(notes))
    times = np.arange(len(analysis["frames"])) * 0.01
    human_hz = at_times(f0, times)
    # Isolate segmentation: supply human voicing/F0, remove the energy/confidence gate.
    oracle = notes_from_frames(
        human_hz, np.ones(len(times)), (human_hz > 0).astype(float), 0.01, 0.35, minimum=0.04
    )
    models = {"generated": notes, "humanF0": oracle}
    matches = {m: {a: note_match(ns, ref) for a, ref in refs.items()} for m, ns in models.items()}
    matches["annotators"] = note_match(refs["A2"], refs["A1"])
    playback_refs = {**refs, "generated": notes}
    with TemporaryDirectory(dir=out) as temp:
        temp = Path(temp)
        filter_capture(decode(wav, 48000)).tofile(temp / "mic.f32")
        save_json(temp / "refs.json", playback_refs)
        subprocess.run(
            [
                node,
                APP / "scripts/replay-vocal-scoring.mjs",
                temp / "mic.f32",
                temp / "refs.json",
                temp / "replay.json",
            ],
            check=True,
        )
        replay = json.loads((temp / "replay.json").read_text(encoding="utf-8"))
    for trial in replay.values():
        frames = trial["frames"]
        truth = at_times(f0, np.array([f["t"] for f in frames]))
        for frame, hz in zip(frames, truth):
            frame["humanMidi"] = 69 + 12 * math.log2(hz / 440) if hz > 0 else None
    data = {
        "track": track,
        "duration": len(audio) / 16000,
        "notes": {**refs, **models},
        "matches": matches,
        "quality": analysis["quality"],
        "model": analysis["model"],
        "replay": replay,
    }
    save_json(out / f"{name}.json", data)
    return data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("zip", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--ai-only", type=Path, metavar="REGISTERED_MODEL_ROOT")
    args = parser.parse_args()
    with args.zip.open("rb") as source:
        digest = hashlib.file_digest(source, "sha256").hexdigest()
    if digest != "e0d6b99d3f9c594afe5ae5c4d7bdacebe569e53b809e90b89d1c771c4f9990e3":
        parser.error("Expected vocadito v3 (Zenodo 5578807)")
    args.output.mkdir(parents=True, exist_ok=False)
    node = APP / "runtime/node.exe"
    if not node.exists():
        node = shutil.which("node")
        if not node:
            parser.error("Node.js is required for production scorer replay")
    with zipfile.ZipFile(args.zip) as archive:
        metadata = list(csv.DictReader(io.StringIO(archive.read("vocadito_metadata.csv").decode())))
        for track in range(1, 13):
            if args.ai_only:
                measure_ai(archive, track, args.output, node, args.ai_only)
                print("AI", track, flush=True)
                continue
            data = measure(archive, track, args.output, node)
            print(track, data["duration"], data["matches"]["generated"]["A1"], flush=True)
    save_json(
        args.output / "run.json",
        {
            "datasetSHA256": digest,
            "mode": "ai" if args.ai_only else "live-and-melody",
            "melodySeed": None if args.ai_only else "numpy and torch: track ID",
            "tracks": [row for row in metadata if int(row["track_id"]) <= 12],
        },
    )


if __name__ == "__main__":
    main()
