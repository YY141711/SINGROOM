# SPDX-License-Identifier: GPL-3.0-only
"""Replay verified Japanese singing and real room responses through the production filter."""
import argparse
import io
import json
from pathlib import Path
import runpy
import subprocess
from tempfile import TemporaryDirectory
import zipfile

import numpy as np
from scipy.io import loadmat
from scipy.signal import fftconvolve

ROOT = Path(__file__).resolve().parent
ACOUSTIC = runpy.run_path(str(ROOT / "compare-acoustic-vocals.py"))
BENCH = ACOUSTIC["BENCH"]
RATE = ACOUSTIC["RATE"]
NODE = ACOUSTIC["BASE"]["NODE"]


def compare_no_speaker(stored, out, guide, truth):
    external = (stored / "external").is_dir()
    groups = sorted((stored / "external").iterdir()) if external else [stored]
    results = {}
    no_voice = lambda _: ("nonvoice", 0)
    for group in groups:

        def pcm(name):
            return np.fromfile(group / f"{name}.f32", dtype="<f4")

        if not group.is_dir():
            continue
        if external:
            ambient, backing, voice = map(pcm, ("noiseOnly", "backingAndNoise", "quietVoice"))
            # The matched inputs differ only by these linear components.
            clips = {
                "ambientOnly": (ambient, no_voice),
                "quietWithAmbient": (voice - backing + ambient, truth),
                "speakerNoiseOnly": (backing, no_voice),
                "quietWithSpeakerNoise": (voice, truth),
            }
        else:
            clips = {
                "uncorrectedBackingOnly": (pcm("backingOnly"), no_voice),
                "quietWithUncorrectedBacking": (pcm("quietVoiceWithBacking"), truth),
                "quietOnly": (pcm("quietVoiceOnly"), truth),
            }
        results[group.name] = {}
        for case, (audio, labels) in clips.items():
            report = ACOUSTIC["replay"](audio, guide, labels, out, filtered=True, noise_pitch=True)
            for before, after in (("baseline", "screened"), ("centered", "screenedCentered")):
                a, b = (set(report[method]["matchedAtSeconds"]) for method in (before, after))
                report[after]["lostMatchAtSeconds"] = sorted(a - b)
                report[after]["newMatchAtSeconds"] = sorted(b - a)
            results[group.name][case] = report
        print(group.name, flush=True)
    if not results:
        raise ValueError("No stored microphone recordings were found")
    BENCH["save_json"](out / "summary.json", results)


def compare_echo_pitch(stored, out, cmd, guide, truth):
    external = (stored / "external").is_dir()
    groups = sorted((stored / "external").iterdir()) if external else [stored]
    results = {}
    no_voice = {"backingAndNoise", "backingOnly", "noiseOnly"}
    for group in groups:
        cases = sorted(p.stem.removesuffix("-corrected") for p in group.glob("*-corrected.f32"))
        if not cases:
            continue
        reports = {}
        with TemporaryDirectory(dir=out) as folder:
            temp = Path(folder)
            subprocess.run([*cmd, "reference", group, temp, *cases], check=True)
            for case in cases:
                pcm = np.fromfile(group / f"{case}-corrected.f32", dtype="<f4")
                report = ACOUSTIC["replay"](
                    pcm,
                    guide,
                    (lambda _: ("nonvoice", 0)) if case in no_voice else truth,
                    temp,
                    filtered=True,
                    echo_reference=temp / f"{case}-echo.f32",
                )
                before = set(report["centered"]["matchedAtSeconds"])
                after = set(report["echoGuard"]["matchedAtSeconds"])
                reports[case] = {
                    **report,
                    "lostMatchAtSeconds": sorted(before - after),
                    "newMatchAtSeconds": sorted(after - before),
                }
        results[group.name] = reports
        if external:
            a = reports["backingAndNoise"]
            b = reports["quietVoice"]
            print(
                f"{group.name}: false {a['centered']['detectedNonvocal']} -> {a['echoGuard']['detectedNonvocal']}, "
                f"quiet pitch {b['centered']['within50c']} -> {b['echoGuard']['within50c']}",
                flush=True,
            )
    if not results:
        raise ValueError("No stored calibrated recordings were found")
    BENCH["save_json"](out / "summary.json", results)


def compare_external(sources, out, cmd, mic_filter, bleed, voice, left, right, guide, truth):
    out.mkdir(exist_ok=False)
    quiet_noise = np.random.default_rng(73)
    # Sustained equipment, broad-band weather, short impacts and other talkers.
    recordings = {
        "vacuum": ("noise-vacuum.wav", 0, "noise-vacuum.wav", 2, 0.008),
        "vacuumMild": ("noise-vacuum.wav", 0, "noise-vacuum.wav", 2, 0.0035),
        "rain": ("noise-rain.wav", 0, "noise-rain.wav", 2, 0.009),
        "typing": (None, 0, "noise-keyboard.wav", 0, 0.009),
        "typingDuringTest": ("noise-keyboard.wav", 0, "noise-keyboard.wav", 1, 0.009),
        "restaurant": ("noise-restaurant.ogg", 4, "noise-restaurant.ogg", 26, 0.009),
        "restaurantMild": ("noise-restaurant.ogg", 4, "noise-restaurant.ogg", 26, 0.0045),
        "newCrowd": ("noise-restaurant.ogg", 4, "noise-cafeteria.ogg", 25, 0.009),
    }

    def noise(filename, seconds, count, rms):
        if not filename:
            return quiet_noise.normal(0, 0.00012, count)
        raw = ACOUSTIC["read_input"](sources, filename)
        start = seconds * RATE
        available = raw[start : start + count]
        if len(available) < count:
            # ESC-50 excerpts are five seconds. Cycle the chosen section with a
            # short fade so wraparound does not create an additional click.
            available = available.copy()
            fade = RATE // 100
            ramp = np.linspace(0, 1, fade)
            available[:fade] *= ramp
            available[-fade:] *= ramp[::-1]
        values = np.resize(available, count)
        return values * (rms / np.sqrt(np.mean(values**2)))

    results = {}
    for name, (cal, cal_start, test, test_start, rms) in recordings.items():
        folder = out / name
        folder.mkdir()
        subprocess.run([*cmd, "probe", folder, "compare"], check=True)
        pl, pr = (np.fromfile(folder / f"probe-{i}.f32", dtype="<f4") for i in (0, 1))
        room_noise = noise(cal, cal_start, len(pl), rms)
        mic_filter(bleed(pl, pr) + room_noise).tofile(folder / "calibration.f32")
        old_l, old_r = (np.fromfile(folder / f"legacy-probe-{i}.f32", dtype="<f4") for i in (0, 1))
        mic_filter(bleed(old_l, old_r) + room_noise[: len(old_l)]).tofile(
            folder / "legacy-calibration.f32"
        )
        test_noise = noise(test, test_start, len(voice), rms)
        accompaniment = bleed(left, right)
        cases = {
            "backingAndNoise": (accompaniment + test_noise, left, right, lambda _: ("nonvoice", 0)),
            "quietVoice": (voice + accompaniment + test_noise, left, right, truth),
            "noiseOnly": (
                test_noise,
                np.zeros_like(left),
                np.zeros_like(right),
                lambda _: ("nonvoice", 0),
            ),
        }
        for case, (mix, l, r, _) in cases.items():
            mic_filter(mix).tofile(folder / f"{case}.f32")
            for channel, ref in (("left", l), ("right", r)):
                ref.astype("<f4").tofile(folder / f"{case}-{channel}.f32")
        subprocess.run([*cmd, "external", folder, *cases], check=True)
        report = json.loads((folder / "calibration.json").read_bytes())
        previous = json.loads((folder / "legacy-calibration.json").read_bytes())
        comparisons = {}
        for case, (_, _, _, label) in cases.items():
            comparisons[case] = {}
            for method, suffix in (
                ("raw", ""),
                ("previous", "-previous"),
                ("candidate", "-corrected"),
            ):
                pcm = np.fromfile(folder / f"{case}{suffix}.f32", dtype="<f4")
                result = ACOUSTIC["replay"](pcm, guide, label, folder, filtered=True)
                comparisons[case][method] = result["centered"]
        results[name] = {
            "recording": test,
            "noiseRms": rms,
            "calibration": {
                method: {k: r[k] for k in ("status", "reduce")}
                for method, r in [("previous", previous), ("candidate", report)]
            },
            "cases": comparisons,
        }
        print(
            f"{name}: {previous['reduce']:.1f} -> {report['reduce']:.1f} dB (calibration check)",
            flush=True,
        )
    BENCH["save_json"](out / "summary.json", results)


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("sources", type=Path)
    args.add_argument("baseline_guide", type=Path)
    args.add_argument("output", type=Path)
    args.add_argument("--external-noise", action="store_true")
    args.add_argument("--pitch-guard", type=Path, help="Reuse PCM from a previous leak comparison")
    args.add_argument(
        "--no-speaker-correction",
        type=Path,
        help="Compare stored microphone signals without subtracting the accompaniment",
    )
    args = args.parse_args()
    out = args.output
    out.mkdir(parents=True, exist_ok=False)
    audio = ACOUSTIC["read_input"](args.sources, "pjs056.wav")
    guide = json.loads(args.baseline_guide.read_bytes())["notes"]
    labels = ACOUSTIC["labels_from_archive"](args.sources / "pjs-labels.zip")
    truth = ACOUSTIC["pjs_truth"](labels, ACOUSTIC["supporting_pitch"](audio))
    node = NODE if NODE.exists() else "node"
    cmd = [node, ROOT / "compare-leak-runtime.mjs"]
    if args.no_speaker_correction:
        compare_no_speaker(args.no_speaker_correction, out, guide, truth)
        return
    if args.pitch_guard:
        compare_echo_pitch(args.pitch_guard, out, cmd, guide, truth)
        return
    with zipfile.ZipFile(args.sources / "air.zip") as archive:
        left_ir = loadmat(io.BytesIO(archive.read(ACOUSTIC["AIR_MEMBER"])), simplify_cells=True)[
            "h_air"
        ]
        right_ir = loadmat(
            io.BytesIO(archive.read("AIR_1_4/air_binaural_office_1_1_2.mat")), simplify_cells=True
        )["h_air"]

    def bleed(left, right):
        return (fftconvolve(left, left_ir) + fftconvolve(right, right_ir))[: len(left)]

    mic_filter = BENCH["filter_capture"]
    dry = ACOUSTIC["backing_signal"](len(audio) / RATE)
    left, right = dry * 0.33, np.roll(dry * 0.26, 670)
    voice = audio * (0.006 / np.sqrt(np.mean(audio[5 * RATE : 14 * RATE] ** 2)))
    if args.external_noise:
        compare_external(
            args.sources,
            out / "external",
            cmd,
            mic_filter,
            bleed,
            voice,
            0.18 * left,
            0.18 * right,
            guide,
            truth,
        )
        return
    subprocess.run([*cmd, "probe", out], check=True)
    rng = np.random.default_rng(7)
    pl, pr = (np.fromfile(out / f"probe-{i}.f32", dtype="<f4") for i in (0, 1))
    ambient = lambda length: rng.normal(0, 0.00012, length)
    mic_filter(bleed(pl, pr) + ambient(len(pl))).tofile(out / "calibration.f32")
    leak = bleed(left, right)
    cases = {
        "backingOnly": (
            0.18 * leak + ambient(len(leak)),
            0.18 * left,
            0.18 * right,
            lambda _: ("nonvoice", 0),
        ),
        "quietVoiceWithBacking": (
            voice + 0.18 * leak + ambient(len(leak)),
            0.18 * left,
            0.18 * right,
            truth,
        ),
        "quietVoiceWithLoudBacking": (voice + leak + ambient(len(leak)), left, right, truth),
        "quietVoiceOnly": (
            voice + ambient(len(voice)),
            np.zeros_like(left),
            np.zeros_like(right),
            truth,
        ),
        "quietVoiceAfterPathChange": (voice + np.roll(leak, 1023), left, right, truth),
    }
    for name, (mix, l, r, _) in cases.items():
        mic_filter(mix).tofile(out / f"{name}.f32")
        for channel, ref in (("left", l), ("right", r)):
            ref.astype("<f4").tofile(out / f"{name}-{channel}.f32")
    subprocess.run([*cmd, "correct", out, *cases], check=True)
    scores = {}
    for name, (_, _, _, labels_for_case) in cases.items():
        scores[name] = {}
        for method, suffix in (("raw", ""), ("corrected", "-corrected")):
            pcm = np.fromfile(out / f"{name}{suffix}.f32", dtype="<f4")
            options = ACOUSTIC["replay"](pcm, guide, labels_for_case, out, filtered=True)
            scores[name][method] = {k: options[k] for k in ("baseline", "centered")}
    test = json.loads((out / "calibration.json").read_bytes())
    span = slice(5 * RATE, 14 * RATE)
    ratio = 20 * np.log10(np.linalg.norm(voice[span]) / np.linalg.norm(leak[span]))
    result = {
        "calibration": {k: test[k] for k in ("before", "after", "reduce")},
        "voiceToLoudBackingDb": float(ratio),
        "moderateBackingLevel": 0.18,
        "cases": scores,
    }
    BENCH["save_json"](out / "summary.json", result)
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
