# SPDX-License-Identifier: GPL-3.0-only
"""Deterministic self-authored harmonic fixture. No music, lyrics or downloads.

Run in the optional Python environment. For baseline comparison, point
--baseline to v3.6.0 alignment/melody.py from its source ZIP.
"""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import sys
import time
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "alignment"))
from melody import extract_analysis
from analysis_metrics import peak_rss_bytes

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--engine", choices=["legacy", "torchcrepe", "pesto"], default="torchcrepe")
parser.add_argument("--baseline", type=Path)
parser.add_argument("--checkpoint", type=Path)
parser.add_argument("--sha256")
parser.add_argument("--output", type=Path, required=True)
parser.add_argument(
    "--without-verification",
    action="store_true",
    help="Benchmark ablation only; not a playback setting",
)
args = parser.parse_args()
if args.engine == "legacy" and not args.baseline:
    parser.error("--baseline is required for legacy")
if args.engine == "pesto" and (not args.checkpoint or not args.sha256):
    parser.error("Pass a trusted checkpoint and its independently verified SHA-256")

truth = [
    {"start": 0.3, "end": 1.1, "midi": 57},
    {"start": 1.1, "end": 1.2, "midi": 59},
    {"start": 1.2, "end": 2.0, "midi": 60},
    {"start": 2.4, "end": 3.6, "midi": 90},
    {"start": 3.6, "end": 4.8, "midi": 29},
]
audio = np.zeros(16000 * 5, dtype=np.float32)
for note in truth:
    start, end = round(note["start"] * 16000), round(note["end"] * 16000)
    t = np.arange(end - start) / 16000
    midi = note["midi"] + 0.35 * np.sin(2 * np.pi * 5 * t)
    phase = np.cumsum(2 * np.pi * 440 * 2 ** ((midi - 69) / 12) / 16000)
    envelope = np.minimum(1, np.minimum(t / 0.015, (len(t) / 16000 - t) / 0.015))
    audio[start:end] = envelope * (
        0.18 * np.sin(phase) + 0.05 * np.sin(2 * phase) + 0.02 * np.sin(3 * phase)
    )

started = time.perf_counter()
if args.engine == "legacy":
    spec = importlib.util.spec_from_file_location("baseline_melody", args.baseline)
    baseline = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(baseline)
    notes = baseline.extract(audio, "cpu", 0.35, lambda *a, **kw: None)
    peak = peak_rss_bytes()
else:
    if args.without_verification:
        import f0_validation

        f0_validation.verify_frames = lambda *a, **kw: 0
    analysis = extract_analysis(
        audio,
        "cpu",
        0.35,
        lambda *a, **kw: None,
        args.engine,
        str(args.checkpoint) if args.checkpoint else None,
        args.sha256,
    )
    notes = analysis["notes"]
    peak = analysis["peakRssBytes"]
elapsed = time.perf_counter() - started


def metrics(onset_tolerance, offset_tolerance):
    used = set()
    matches = []
    for note in notes:
        candidates = [
            (abs(note["start"] - reference["start"]), i, reference)
            for i, reference in enumerate(truth)
            if i not in used
            and note["midi"] == reference["midi"]
            and abs(note["start"] - reference["start"]) <= onset_tolerance
            and abs(note["end"] - reference["end"]) <= offset_tolerance
        ]
        if candidates:
            _, i, reference = min(candidates)
            used.add(i)
            matches.append((note, reference))
    precision = len(matches) / max(1, len(notes))
    recall = len(matches) / len(truth)
    return {
        "precision": precision,
        "recall": recall,
        "f1": 2 * precision * recall / (precision + recall) if precision + recall else 0,
        "onsetErrorMs": (
            sum(abs(n["start"] - r["start"]) * 1000 for n, r in matches) / len(matches)
            if matches
            else None
        ),
        "offsetErrorMs": (
            sum(abs(n["end"] - r["end"]) * 1000 for n, r in matches) / len(matches)
            if matches
            else None
        ),
    }


samples = []
for t in np.arange(0, 5, 0.01):
    expected = next((n for n in truth if n["start"] <= t < n["end"]), None)
    actual = next((n for n in notes if n["start"] <= t < n["end"]), None)
    if expected:
        error = abs(actual["midi"] - expected["midi"]) * 100 if actual else None
        samples.append(error)
pitch_accuracy = sum(e is not None and e <= 50 for e in samples) / len(samples)
octave_errors = sum(
    e is not None and e >= 1150 and abs(e - 1200 * round(e / 1200)) <= 50 for e in samples
) / len(samples)
result = {
    "fixture": "harmonic-five-notes-1",
    "audioSha256": hashlib.sha256(audio.tobytes()).hexdigest(),
    "engine": args.engine,
    "verification": args.engine != "legacy" and not args.without_verification,
    "duration": 5,
    "elapsedSeconds": elapsed,
    "rtf": elapsed / 5,
    "peakRssBytes": peak,
    "notes": notes,
    "noteGridPitchAccuracy50cents": pitch_accuracy,
    "noteGridOctaveErrorRate": octave_errors,
    "strict50ms": metrics(0.05, 0.05),
    "tolerant100_150ms": metrics(0.1, 0.15),
}
args.output.write_text(json.dumps(result, indent=2), encoding="utf-8")
print(json.dumps({key: value for key, value in result.items() if key != "notes"}, indent=2))
