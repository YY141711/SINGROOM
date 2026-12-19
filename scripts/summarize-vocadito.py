# SPDX-License-Identifier: GPL-3.0-only
"""Summarize a completed benchmark-vocadito replay; no network or model needed."""
import csv
import json
from pathlib import Path
import statistics
import sys


def frame_metrics(frames):
    voiced = [f for f in frames if f["humanMidi"] is not None]
    pairs = [f for f in voiced if f["midi"] is not None]
    errors = [abs(f["midi"] - f["humanMidi"]) * 100 for f in pairs]
    return {
        "referenceVoiced": len(voiced),
        "missing": len(voiced) - len(pairs),
        "within50c": sum(e <= 50 for e in errors),
        "octaveBand": sum(1150 <= e <= 1250 for e in errors),
        "referenceUnvoiced": len(frames) - len(voiced),
        "falseVoiced": sum(f["humanMidi"] is None and f["midi"] is not None for f in frames),
        "pairedMedianCents": statistics.median(errors) if errors else None,
    }


def agreement_counts(items):
    hits, pred, ref = (sum(x[k] for x in items) for k in ("hits", "pred", "ref"))
    return {"hits": hits, "pred": pred, "ref": ref, "F1": 2 * hits / (pred + ref)}


def examples(data):
    rows = []
    notes = data["notes"]
    for i, a in enumerate(notes["A1"]):
        # Select unambiguous test intervals before looking for model errors.
        if not any(
            a["midi"] == b["midi"]
            and abs(a["start"] - b["start"]) <= 0.05
            and abs(a["end"] - b["end"]) <= 0.05
            for b in notes["A2"]
        ):
            continue
        frames = [
            f
            for f in data["replay"]["A1"]["frames"]
            if f["noteIndex"] == i and f["humanMidi"] is not None
        ]
        if len(frames) < 3:
            continue
        parts = [
            n
            for n in notes["generated"]
            if min(a["end"], n["end"]) - max(a["start"], n["start"]) >= 0.04
        ]
        rows.append(
            {
                "track": data["track"],
                **a,
                **frame_metrics(frames),
                "medianRms": statistics.median(f["rms"] for f in frames),
                "generatedMidi": [n["midi"] for n in parts],
                "scoreEligible": sum(n["confidence"] >= 0.5 for n in parts),
            }
        )
    return rows


def main(directory, ai_directory=None):
    run = json.loads((directory / "run.json").read_text())
    tracks = [
        json.loads((directory / f"vocadito_{row['track_id']}.json").read_text("utf-8"))
        for row in run["tracks"]
    ]
    rows = []
    for track in tracks:
        r = track["replay"]
        row = {
            "track": track["track"],
            "seconds": track["duration"],
            "generatedNotes": len(track["notes"]["generated"]),
            "lowConfidence": track["quality"]["lowConfidenceNotes"],
            **frame_metrics(r["A1"]["frames"]),
        }
        for key, trial in r.items():
            for metric in ["valid", "score", "accuracy", "rhythm", "coverage"]:
                row[f"{key}_{metric}"] = trial["result"].get(metric)
        if ai_directory:
            ai_file = ai_directory / f"vocadito_{track['track']}.json"
            ai = json.loads(ai_file.read_text(encoding="utf-8"))["results"]["A1"]
            for metric in ["valid", "score", "accuracy", "rhythm", "coverage"]:
                row[f"AI_{metric}"] = ai.get(metric)
        rows.append(row)
    with (directory / "tracks.csv").open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=rows[0])
        writer.writeheader()
        writer.writerows(rows)
    summary = {
        "seconds": sum(t["duration"] for t in tracks),
        "singers": len({r["singer_id"] for r in run["tracks"]}),
        "A1frames": frame_metrics([f for t in tracks for f in t["replay"]["A1"]["frames"]]),
        "lowConfidence": sum(r["lowConfidence"] for r in rows),
        "matches": {
            m: {a: agreement_counts([t["matches"][m][a] for t in tracks]) for a in ["A1", "A2"]}
            for m in ["generated", "humanF0"]
        },
        "A2vsA1": agreement_counts([t["matches"]["annotators"] for t in tracks]),
    }
    summary["conditions"] = {}
    for key in [*tracks[0]["replay"], *(["AI"] if ai_directory else [])]:
        valid = [r for r in rows if r[f"{key}_valid"]]
        condition = {"validTracks": len(valid)}
        for metric in ["score", "accuracy", "rhythm", "coverage"]:
            values = [r[f"{key}_{metric}"] for r in valid if r[f"{key}_{metric}"] is not None]
            condition[metric] = statistics.median(values) if values else None
        summary["conditions"][key] = condition
    (directory / "summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    (directory / "examples.json").write_text(
        json.dumps([e for t in tracks for e in examples(t)], indent=2), encoding="utf-8"
    )
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]) if len(sys.argv) > 2 else None)
