# SPDX-License-Identifier: GPL-3.0-only
"""Compare the experimental scoring and note boundaries against the same corpus."""
import argparse
import hashlib
import json
from pathlib import Path
import runpy
import statistics
import subprocess
from tempfile import TemporaryDirectory
import zipfile

import numpy as np

SCRIPTS = Path(__file__).resolve().parent
BENCH = runpy.run_path(str(SCRIPTS / "benchmark-vocadito.py"))
BOUNDARIES = runpy.run_path(str(SCRIPTS / "note-boundary-prototype.py"))
SUMMARY = runpy.run_path(str(SCRIPTS / "summarize-vocadito.py"))
from f0_validation import periodic_pitch

NODE = SCRIPTS.parent / "runtime/node.exe"


def score_track(wav, f0, refs, out):
    with TemporaryDirectory(dir=out) as temp:
        path = Path(temp)
        BENCH["filter_capture"](BENCH["decode"](wav, 48000)).tofile(path / "mic.f32")
        BENCH["save_json"](path / "refs.json", refs)
        subprocess.run(
            [
                NODE if NODE.exists() else "node",
                SCRIPTS / "replay-vocal-scoring.mjs",
                path / "mic.f32",
                path / "refs.json",
                path / "replay.json",
                "--quiet-comparison",
            ],
            check=True,
        )
        trials = json.loads((path / "replay.json").read_bytes())
    for condition in ["original", "halfGain"]:
        for trial in trials[condition].values():
            frames = trial["frames"]
            times = np.array([f["t"] for f in frames])
            truth = BENCH["at_times"](f0, times)
            voiced_times = f0[f0[:, 1] > 0, 0]
            absent = np.abs(times[:, None] - voiced_times[None, :]).min(axis=1) > 0.06
            for frame, hz, interior in zip(frames, truth, absent):
                frame["humanMidi"] = float(69 + 12 * np.log2(hz / 440)) if hz > 0 else None
                frame["unvoicedInterior"] = bool(interior)
    return trials


def scoring_summary(trials, condition, method):
    rows = [t[condition][method] for t in trials]
    frames = [f for row in rows for f in row["frames"]]
    if condition in ("silence", "whiteNoise"):
        return {
            "windows": len(frames),
            "detected": sum(f["midi"] is not None for f in frames),
            "validScores": sum(row["result"]["valid"] for row in rows),
        }
    interior = [f for f in frames if f["unvoicedInterior"]]
    valid = [row["result"] for row in rows if row["result"]["valid"]]
    return {
        **SUMMARY["frame_metrics"](frames),
        "interiorUnvoiced": len(interior),
        "interiorFalseVoiced": sum(f["midi"] is not None for f in interior),
        "rescuedWindows": sum(bool(f.get("quietRetry")) and f["midi"] is not None for f in frames),
        "validScores": len(valid),
        "medianScore": statistics.median(r["score"] for r in valid) if valid else None,
    }


def note_diagnostics(notes, refs):
    same_notes = [
        a
        for a in refs["A1"]
        if any(
            a["midi"] == b["midi"]
            and abs(a["start"] - b["start"]) <= 0.05
            and abs(a["end"] - b["end"]) <= 0.05
            for b in refs["A2"]
        )
    ]
    fragments = 0
    for ref in same_notes:
        count = sum(
            ref["start"] <= (n["start"] + n["end"]) / 2 < ref["end"]
            and min(n["end"], ref["end"]) - max(n["start"], ref["start"]) >= 0.04
            for n in notes
        )
        fragments += count > 1
    repeats = [
        (a, b)
        for a, b in zip(same_notes, same_notes[1:])
        if a["midi"] == b["midi"] and -0.001 <= b["start"] - a["end"] <= 0.06
    ]
    recalled = sum(
        any(n["midi"] == b["midi"] and abs(n["start"] - b["start"]) <= 0.06 for n in notes)
        and any(
            n["midi"] == a["midi"]
            and n["start"] < b["start"] - 0.065
            and a["start"] < n["end"] <= b["start"] + 0.06
            for n in notes
        )
        for a, b in repeats
    )
    short = [n for n in same_notes if 0.06 <= n["end"] - n["start"] <= 0.15]
    short_candidates = [n for n in notes if n["end"] - n["start"] <= 0.18]
    matched_short = BENCH["note_match"](short_candidates, short, 0.055, 0.055)
    return {
        "consensusNotes": len(same_notes),
        "fragmented": int(fragments),
        "repeatBoundaries": len(repeats),
        "recalledRepeatBoundaries": int(recalled),
        "shortConsensusNotes": len(short),
        "matchedShortNotes": matched_short["hits"],
    }


def note_trials(track, wav, f0, refs, source, out):
    name = f"vocadito_{track}"
    baseline = json.loads((source / f"{name}.json").read_bytes())["notes"]
    audio = (np.clip(BENCH["decode"](wav, 16000), -1, 1) * 32767).astype("<i2").astype(
        "float32"
    ) / 32768
    centers = np.arange(0, len(audio), 160)
    midi = BOUNDARIES["waveform_midi"](audio)
    prototype, splits = BOUNDARIES["revise_notes"](baseline["generated"], midi, audio)
    stronger, splits_v2 = BOUNDARIES["revise_notes"](baseline["generated"], midi, audio, version=2)
    integrated, splits_v3 = BOUNDARIES["revise_notes"](
        baseline["generated"], midi, audio, version=3
    )
    human_hz = BENCH["at_times"](f0, centers / 16000)
    human_midi = np.full(len(centers), np.nan)
    voiced = human_hz > 0
    human_midi[voiced] = 69 + 12 * np.log2(human_hz[voiced] / 440)
    oracle = baseline["humanF0"]
    oracle_prototype, _ = BOUNDARIES["revise_notes"](oracle, human_midi, audio)
    (out / f"{name}-prototype.mid").write_bytes(BENCH["midi_bytes"](prototype))
    (out / f"{name}-v2.mid").write_bytes(BENCH["midi_bytes"](stronger))
    (out / f"{name}-v3.mid").write_bytes(BENCH["midi_bytes"](integrated))
    notes = {
        "baseline": baseline["generated"],
        "prototype": prototype,
        "v2": stronger,
        "v3": integrated,
        "humanF0Baseline": oracle,
        "humanF0Prototype": oracle_prototype,
    }
    matches = {
        method: {annotator: BENCH["note_match"](ns, ref) for annotator, ref in refs.items()}
        for method, ns in notes.items()
    }
    diagnostics = {method: note_diagnostics(ns, refs) for method, ns in notes.items()}
    return {
        "notes": notes,
        "splits": splits,
        "splits_v2": splits_v2,
        "splits_v3": splits_v3,
        "matches": matches,
        "references": refs,
        "diagnostics": diagnostics,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("zip", type=Path)
    parser.add_argument("output", type=Path)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--scoring", action="store_true")
    group.add_argument("--note-baseline", type=Path)
    args = parser.parse_args()
    with args.zip.open("rb") as file:
        digest = hashlib.file_digest(file, "sha256").hexdigest()
    if digest != "e0d6b99d3f9c594afe5ae5c4d7bdacebe569e53b809e90b89d1c771c4f9990e3":
        parser.error("Expected the pinned vocadito v3 ZIP")
    if args.note_baseline:
        run = json.loads((args.note_baseline / "run.json").read_bytes())
        if run["datasetSHA256"] != digest or [int(t["track_id"]) for t in run["tracks"]] != list(
            range(1, 13)
        ):
            parser.error("The MIDI baseline must come from the same 12 recordings")
    args.output.mkdir(parents=True, exist_ok=False)
    trials = []
    with zipfile.ZipFile(args.zip) as archive:
        for track in range(1, 13):
            name = f"vocadito_{track}"
            wav = archive.read(f"Audio/{name}.wav")
            f0 = BENCH["load_csv"](archive, f"Annotations/F0/{name}_f0.csv")
            refs = BENCH["references"](archive, name)
            trial = (
                score_track(wav, f0, refs, args.output)
                if args.scoring
                else note_trials(track, wav, f0, refs, args.note_baseline, args.output)
            )
            trials.append(trial)
            BENCH["save_json"](args.output / f"{name}.json", trial)
            print(name, flush=True)
    if args.scoring:
        summary = {
            condition: {
                method: scoring_summary(trials, condition, method)
                for method in trials[0][condition]
            }
            for condition in trials[0]
        }
    else:
        summary = {
            method: {
                **{
                    a: SUMMARY["agreement_counts"]([t["matches"][method][a] for t in trials])
                    for a in ("A1", "A2")
                },
                **{
                    metric: sum(t["diagnostics"][method][metric] for t in trials)
                    for metric in trials[0]["diagnostics"][method]
                },
            }
            for method in trials[0]["matches"]
        }
    BENCH["save_json"](args.output / "summary.json", summary)
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
