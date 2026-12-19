# SPDX-License-Identifier: GPL-3.0-only
"""Compare the same microphone traces and measured-room accompaniment controls."""
import argparse
import io
import json
import math
from pathlib import Path
import runpy
import subprocess
from tempfile import TemporaryDirectory
import zipfile

import numpy as np
from scipy.io import loadmat
from scipy.signal import fftconvolve, resample_poly

ROOT = Path(__file__).resolve().parent
BASE = runpy.run_path(str(ROOT / "compare-vocal-prototypes.py"))
BENCH = BASE["BENCH"]
from melody import build_notes  # noqa: E402

RATE = 48000
AIR_MEMBER = "AIR_1_4/air_binaural_office_0_1_2.mat"
UNVOICED = {"SP", "AP", "exh", "t", "k", "sh", "s", "h", "f", "p", "ch", "ts"}
VOWELS = {"a", "i", "u", "e", "o", "N", "m", "n"}


def read_input(folder, name):
    return BENCH["decode"]((folder / name).read_bytes(), RATE)


def supporting_pitch(audio):
    """A low-bandwidth acoustic proxy, never treated as human-labeled F0."""
    samples = resample_poly(audio, 1, 3)
    centers = np.arange(0, len(samples), 160)
    pitch = np.zeros(len(centers))
    energy = np.zeros(len(centers))
    for i, at in enumerate(centers):
        frame = samples[max(0, at - 480) : at + 480]
        energy[i] = np.sqrt(np.mean(frame**2))
        value = BASE["periodic_pitch"](frame)
        if value is not None and value[1] >= 0.91 and 60 <= value[0] <= 800:
            pitch[i] = value[0]
    return centers / 16000, pitch, energy


def padded_reference(notes, duration):
    """Evaluate even labeled nonvocal frames; do not interpret the resulting score."""
    reference = []
    previous = 0
    first = notes[0]["midi"] if notes else 60
    for n in notes:
        if previous < n["start"]:
            reference.append(
                {
                    "start": previous,
                    "end": n["start"],
                    "midi": reference[-1]["midi"] if reference else first,
                }
            )
        reference.append({k: n[k] for k in ("start", "end", "midi")})
        previous = n["end"]
    if previous < duration:
        reference.append(
            {
                "start": previous,
                "end": duration,
                "midi": reference[-1]["midi"] if reference else first,
            }
        )
    return reference


def replay(
    audio,
    notes,
    truth,
    out,
    unlabeled=False,
    filtered=False,
    echo_reference=None,
    noise_pitch=False,
):
    with TemporaryDirectory(dir=out) as folder:
        temp = Path(folder)
        (audio if filtered else BENCH["filter_capture"](audio)).tofile(temp / "mic.f32")
        BENCH["save_json"](temp / "notes.json", {"A1": padded_reference(notes, len(audio) / RATE)})
        subprocess.run(
            [
                BASE["NODE"] if BASE["NODE"].exists() else "node",
                ROOT / "replay-vocal-scoring.mjs",
                temp / "mic.f32",
                temp / "notes.json",
                temp / "result.json",
                *(
                    ["--echo-pitch-comparison", echo_reference]
                    if echo_reference
                    else [
                        (
                            "--field-comparison"
                            if unlabeled
                            else (
                                "--noise-pitch-comparison"
                                if noise_pitch
                                else "--acoustic-comparison"
                            )
                        ),
                    ]
                ),
            ],
            check=True,
        )
        trials = json.loads((temp / "result.json").read_bytes())["original"]
    summary = {}
    for method, result in trials.items():
        counts = dict(
            windows=len(result["frames"]),
            voicedWindows=sum(f["midi"] is not None for f in result["frames"]),
            vocal=0,
            detectedVocal=0,
            nonvocal=0,
            detectedNonvocal=0,
            pitchReference=0,
            within50c=0,
        )
        matched = []
        for frame in result["frames"]:
            phase, hz = truth(frame["t"])
            detected = frame["midi"] is not None
            if phase == "voice":
                counts["vocal"] += 1
                counts["detectedVocal"] += detected
                if hz:
                    counts["pitchReference"] += 1
                    if detected and abs(frame["midi"] - (69 + 12 * math.log2(hz / 440))) <= 0.50:
                        counts["within50c"] += 1
                        matched.append(round(frame["t"], 6))
            if phase == "nonvoice":
                counts["nonvocal"] += 1
                counts["detectedNonvocal"] += detected
        if echo_reference or noise_pitch:
            counts["matchedAtSeconds"] = matched
        summary[method] = counts
    return summary


def labels_from_archive(path):
    with zipfile.ZipFile(path) as archive:
        label = archive.read("pjs-manual-labels-main/v2/pjs056.lab").decode()
    return [(int(a) / 1e7, int(b) / 1e7, p) for a, b, p in (s.split() for s in label.splitlines())]


def pjs_truth(labels, proxy):
    times, pitches, _ = proxy

    def truth(at):
        for start, end, label in labels:
            if start + 0.025 <= at < end - 0.025:
                if label in VOWELS:
                    return "voice", float(pitches[min(len(times) - 1, round(at * 100))])
                if label in UNVOICED:
                    return "nonvoice", 0
        return "uncertain", 0

    return truth


def backing_signal(duration):
    """A deterministic bass/chord/percussion test accompaniment."""
    out = np.zeros(round(duration * RATE))
    rng = np.random.default_rng(7103)
    for beat, begin in enumerate(range(0, len(out), RATE // 2)):
        t = np.arange(min(RATE // 2, len(out) - begin)) / RATE
        root = [48, 55, 53, 50][(beat // 4) % 4]
        block = np.zeros(len(t))
        for note, level in [(root - 12, 0.5), (root, 0.22), (root + 4, 0.20), (root + 7, 0.16)]:
            ph = 2 * np.pi * 440 * 2 ** ((note - 69) / 12) * t
            block += (
                level * (np.sin(ph) + 0.3 * np.sin(2 * ph) + 0.12 * np.sin(3 * ph)) * np.exp(-4 * t)
            )
        block += 0.26 * rng.standard_normal(len(t)) * np.exp(-20 * t)
        out[begin : begin + len(t)] = block * np.minimum(1, t / 0.005)
    return out


def measured_backing(path, length):
    with zipfile.ZipFile(path) as archive:
        ir = loadmat(io.BytesIO(archive.read(AIR_MEMBER)), simplify_cells=True)
    assert ir["air_info"]["fs"] == RATE
    dry = backing_signal(length / RATE)
    return dry, fftconvolve(dry, ir["h_air"])[:length]


def suppress_backing(mix, dry, calibration):
    """Estimate a static echo path from separate accompaniment-only calibration."""
    learn = int(RATE * calibration)
    check = learn + RATE // 2
    taper = np.ones(learn)
    tail = min(RATE // 2, learn)
    taper[-tail:] = np.cos(np.arange(tail) * np.pi / (2 * tail)) ** 2
    x = np.fft.rfft(dry[:learn] * taper, n=2 * learn)
    y = np.fft.rfft(mix[:learn] * taper, n=2 * learn)
    power = abs(x) ** 2
    if np.max(power) <= 0:
        return mix, 0.0
    kernel = np.fft.irfft(y * x.conj() / (power + 1e-7 * np.max(power)))[: RATE // 2]
    residual = mix - fftconvolve(dry, kernel)[: len(mix)]
    before = np.mean(mix[learn:check] ** 2)
    after = np.mean(residual[learn:check] ** 2)
    reduction = 0.0 if before <= 0 else float(10 * np.log10(before / max(after, 1e-16)))
    return (residual if reduction >= 3 else mix), reduction


def field_comparison(source, out, cached_guide):
    audio = BENCH["decode"](source.read_bytes(), RATE)
    excerpt_seconds = min(30, len(audio) / RATE)
    clean = resample_poly(audio[: round(excerpt_seconds * RATE)], 1, 3).astype("float32")
    report = {
        "source": source.name,
        "scoringSeconds": len(audio) / RATE,
        "guideSeconds": excerpt_seconds,
        "captureModes": {
            name: replay(samples, [], lambda _: ("uncertain", 0), out, unlabeled=True)
            for name, samples in (("original", audio), ("half", audio * 0.5))
        },
        "guideModes": {},
    }
    BENCH["save_json"](out / "capture-summary.json", report["captureModes"])
    if cached_guide:
        result = json.loads(cached_guide.read_bytes())
    else:
        print(f"Extracting pitch for {excerpt_seconds:g} seconds", flush=True)
        np.random.seed(56)
        result = BENCH["extract_analysis"](clean, "cpu", 0.35, lambda *args, **kwargs: None)
    BENCH["save_json"](out / "standard.json", result)
    for method in ("standard", "experimental"):
        notes = build_notes(result["frames"], clean, 0.01, 0.35, result["model"]["name"], method)
        if method == "experimental":
            BENCH["save_json"](out / "experimental-notes.json", notes)
        (out / f"{method}.mid").write_bytes(BENCH["midi_bytes"](notes))
        report["guideModes"][method] = {
            "notes": len(notes),
            "shortNotesAtMost120ms": sum(n["end"] - n["start"] <= 0.120001 for n in notes),
            "samePitchPairsWithin150ms": sum(
                a["midi"] == b["midi"] and 0 <= round(b["start"] - a["end"], 6) <= 0.15
                for a, b in zip(notes, notes[1:])
            ),
        }
    BENCH["save_json"](out / "field-summary.json", report)
    print(json.dumps(report, indent=2))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sources", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--guide", type=Path, help="Reuse the baseline analysis JSON")
    parser.add_argument(
        "--field", action="store_true", help="Compare a real, unlabeled mixture file"
    )
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=False)
    s, out = args.sources, args.output
    if args.field:
        field_comparison(s, out, args.guide)
        return
    audio = read_input(s, "pjs056.wav")
    if args.guide:
        analysis = json.loads(args.guide.read_bytes())
    else:
        clean = resample_poly(audio, 1, 3).astype("float32")
        np.random.seed(56)
        analysis = BENCH["extract_analysis"](clean, "cpu", 0.35, lambda *a, **kw: None)
        BENCH["save_json"](out / "pjs056-analysis.json", analysis)
    labels = labels_from_archive(s / "pjs-labels.zip")
    proxy = supporting_pitch(audio)
    truth = pjs_truth(labels, proxy)
    scores = {
        name: replay(x, analysis["notes"], truth, out)
        for name, x in [("pjsOriginal", audio), ("pjsHalf", audio * 0.5)]
    }
    guide = analysis["notes"]
    dry, leak = measured_backing(s / "air.zip", len(audio))
    vocal = audio * (0.025 / np.sqrt(np.mean(audio[5 * RATE : 14 * RATE] ** 2)))
    leak *= 0.025 / np.sqrt(np.mean(leak[5 * RATE : 14 * RATE] ** 2))
    for db in (6, 0):
        mix = vocal + leak * 10 ** (-db / 20)
        scores[f"pjsAir{db}dB"] = replay(mix, guide, truth, out)
        residual, reduction = suppress_backing(mix, dry, 3.0)
        scores[f"pjsAir{db}dBCancel"] = replay(residual, guide, truth, out)
        scores[f"pjsAir{db}dBCancel"]["heldOutReductionDb"] = reduction
    scores["accompanimentOnly"] = replay(leak, guide, lambda _: ("nonvoice", 0), out)
    residual, reduction = suppress_backing(leak, dry, 3.0)
    scores["accompanimentOnlyCancel"] = replay(residual, guide, lambda _: ("nonvoice", 0), out)
    scores["accompanimentOnlyCancel"]["heldOutReductionDb"] = reduction

    contact = read_input(s, "dcs-alto-lrx.mp3")
    mic = read_input(s, "dcs-alto-dyn.mp3")
    _, hz, rms = supporting_pitch(contact)
    voiced = (hz > 0) & (rms >= 0.06 * np.percentile(rms, 90))
    no_contact = rms < 0.06 * np.percentile(rms, 90)
    notes = BENCH["notes_from_frames"](hz, voiced.astype(float), voiced.astype(float))

    def contact_truth(at):
        i = round(at * 100)
        if 5 <= i < len(hz) - 5 and np.all(no_contact[i - 5 : i + 6]):
            return "nonvoice", 0
        if 0 <= i < len(hz) and voiced[i]:
            return "voice", float(hz[i])
        return "uncertain", 0

    scores["dcsLiveMic"] = replay(mic, notes, contact_truth, out)
    scores["dcsLiveMicHalf"] = replay(mic * 0.5, notes, contact_truth, out)
    scores["dcsRoomMic"] = replay(read_input(s, "dcs-room.mp3"), notes, contact_truth, out)
    street = s / "street-karaoke-preview.mp3"
    if street.is_file():
        # A real karaoke recording without isolated singing or reference timestamps.
        scores["streetKaraokeUnlabeled"] = replay(
            read_input(s, street.name), [], lambda _: ("uncertain", 0), out
        )
    midi = np.full(len(proxy[1]), np.nan)
    v = proxy[1] > 0
    midi[v] = 69 + 12 * np.log2(proxy[1][v] / 440)
    generated = {
        str(version): BASE["BOUNDARIES"]["revise_notes"](
            guide, midi, resample_poly(audio, 1, 3), version=version
        )
        for version in (1, 2)
    }
    midi_report = {
        "baseline": guide,
        **{key: notes for key, (notes, _) in generated.items()},
        "splits": {key: cuts for key, (_, cuts) in generated.items()},
    }
    for key in ("baseline", "1", "2"):
        (out / f"pjs056-{key}.mid").write_bytes(BENCH["midi_bytes"](midi_report[key]))
    BENCH["save_json"](out / "midi.json", midi_report)
    BENCH["save_json"](out / "scoring.json", scores)
    print(json.dumps(scores, indent=2))


if __name__ == "__main__":
    main()
