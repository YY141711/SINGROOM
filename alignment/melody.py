# SPDX-License-Identifier: GPL-3.0-only
"""Monophonic vocal melody extraction. Unvoiced frames remain rests."""
import math
import struct
import numpy as np
import time

BOUNDARY_REVISIONS = {"standard": "phrase-4", "experimental": "boundary-4"}


def notes_from_frames(frequencies, confidence, energy, hop=0.01, threshold=0.35, minimum=0.08):
    pitches = [
        69 + 12 * math.log2(float(f) / 440) if f > 0 and c >= threshold and e >= 0.003 else None
        for f, c, e in zip(frequencies, confidence, energy)
    ]
    # Repair only short confidence dropouts bounded by the same sung pitch.
    # Energy-zero rests, long gaps, and different notes must remain separate.
    i = 0
    while i < len(pitches):
        if pitches[i] is not None:
            i += 1
            continue
        begin = i
        while i < len(pitches) and pitches[i] is None:
            i += 1
        if (
            begin > 0
            and i < len(pitches)
            and (i - begin) * hop <= 0.06
            and abs(pitches[begin - 1] - pitches[i]) < 0.6
            and all(e >= 0.003 for e in energy[begin:i])
        ):
            pitches[begin:i] = [pitches[begin - 1]] * (i - begin)
    # A low-confidence octave spike surrounded by the same reliable pitch is
    # detector evidence, not a new note. Preserve confident short ornaments.
    begin = 1
    while begin < len(pitches) - 1:
        previous = pitches[begin - 1]
        if (
            previous is None
            or pitches[begin] is None
            or abs(abs(pitches[begin] - previous) - 12) > 0.5
        ):
            begin += 1
            continue
        end = begin
        while end < len(pitches) and pitches[end] is not None and abs(pitches[end] - previous) > 10:
            end += 1
        if (
            end < len(pitches)
            and pitches[end] is not None
            and (end - begin) * hop <= 0.06
            and abs(pitches[end] - previous) < 0.5
            and confidence[begin - 1] >= 0.85
            and confidence[end] >= 0.85
            and all(c < 0.8 for c in confidence[begin:end])
        ):
            pitches[begin:end] = [previous] * (end - begin)
        begin = max(begin + 1, end)
    radius = max(1, round(0.025 / hop))
    smooth = pitches.copy()
    for i, p in enumerate(pitches):
        if p is None:
            continue
        a = i
        b = i + 1
        while a > max(0, i - radius) and pitches[a - 1] is not None:
            a -= 1
        while b < min(len(pitches), i + radius + 1) and pitches[b] is not None:
            b += 1
        smooth[i] = float(np.median(pitches[a:b]))
    # Hysteresis and a sustained transition avoid turning vibrato into notes.
    smoothed = []
    current = None
    candidate = None
    candidate_start = 0
    hold = max(1, round(0.05 / hop))
    for i, p in enumerate(smooth):
        if p is None:
            current = None
            candidate = None
            smoothed.append(None)
            continue
        if current is None:
            current = round(p)
        target = round(p) if abs(p - current) >= 0.8 else current
        if target == current:
            candidate = None
        elif target != candidate:
            candidate = target
            candidate_start = i
        elif i - candidate_start + 1 >= hold or (
            # A short, steady final syllable cannot wait for another voiced frame.
            (i + 1 == len(smooth) or smooth[i + 1] is None)
            and (i - candidate_start + 1) * hop >= max(minimum, 0.04)
            and 2 <= abs(target - current) < 12
            and all(
                confidence[j] >= 0.85 and abs(pitches[j] - target) <= 0.25
                for j in range(candidate_start, i + 1)
            )
        ):
            current = target
            smoothed[candidate_start:i] = [current] * (i - candidate_start)
            candidate = None
        smoothed.append(current)
    notes = []
    start = 0
    previous = None
    for i, p in enumerate(smoothed + [None]):
        if p != previous:
            if previous is not None and (i - start) * hop >= minimum and 0 <= previous <= 127:
                notes.append(
                    {
                        "start": round(start * hop, 4),
                        "end": round(i * hop, 4),
                        "midi": previous,
                        "confidence": float(np.mean(confidence[start:i])),
                        "estimatedPitch": float(
                            np.median([p for p in pitches[start:i] if p is not None])
                        ),
                        "manualEdited": False,
                    }
                )
            previous = p
            start = i
    phrase = 0
    for index, note in enumerate(notes):
        if index and note["start"] - notes[index - 1]["end"] > 0.5:
            phrase += 1
        note["phraseId"] = phrase
    return notes


def midi_bytes(notes):
    def vlq(n):
        b = [n & 127]
        n >>= 7
        while n:
            b.insert(0, (n & 127) | 128)
            n >>= 7
        return bytes(b)

    events = []
    for n in notes:
        events += [(round(n["start"] * 960), 1, n["midi"]), (round(n["end"] * 960), 0, n["midi"])]
    track = bytearray(b"\x00\xff\x51\x03\x07\xa1\x20")
    last = 0
    for t, on, n in sorted(events):
        track += vlq(t - last) + bytes([0x90 if on else 0x80, n, 80 if on else 0])
        last = t
    track += b"\x00\xff\x2f\x00"
    return (
        b"MThd"
        + struct.pack(">IHHH", 6, 0, 1, 480)
        + b"MTrk"
        + struct.pack(">I", len(track))
        + track
    )


def extract(audio, device, threshold, emit):
    return extract_analysis(audio, device, threshold, emit)["notes"]


def extract_analysis(
    audio,
    device,
    threshold,
    emit,
    engine="torchcrepe",
    checkpoint=None,
    sha256=None,
    boundaries="standard",
):
    import torch
    from ai_scoring_worker import attach_rms
    from analysis_metrics import peak_rss_bytes

    started = time.perf_counter()
    frequencies = []
    probabilities = []
    torch.set_num_threads(min(2, torch.get_num_threads()))
    if device == "cuda":
        torch.cuda.set_per_process_memory_fraction(0.5)
    if engine == "pesto":
        from pesto_backend import infer

        measured = infer(
            audio,
            16000,
            checkpoint,
            sha256,
            device,
            lambda p: emit(
                "progress", percent=40 + int(p * 50), message="PESTOで音高を解析しています"
            ),
            max_seconds=1800,
        )
        frames = attach_rms(measured["frames"], audio)
        device = measured["device"]
        hop = 0.02
        model = measured["model"]
    elif engine == "torchcrepe":
        import torchcrepe
        import importlib.metadata

        hop = 0.01
        model = {"name": "torchcrepe-full", "version": importlib.metadata.version("torchcrepe")}
        for first in range(0, len(audio), 128000):
            last = min(len(audio), first + 128000)
            left, right = max(0, first - 3200), min(len(audio), last + 3200)
            emit(
                "progress",
                percent=40 + int(50 * first / max(1, len(audio))),
                message="torchcrepeで音高を解析しています: " + device,
            )
            tensor = torch.tensor(audio[left:right].copy()).unsqueeze(0)
            with torch.inference_mode():
                f, c = torchcrepe.predict(
                    tensor,
                    16000,
                    160,
                    40,
                    2000,
                    "full",
                    batch_size=128,
                    device=device,
                    return_periodicity=True,
                )
            start_index = round((first - left) / 160)
            count = math.ceil((last - first) / 160)
            frequencies.extend(f[0, start_index : start_index + count].cpu().tolist())
            probabilities.extend(c[0, start_index : start_index + count].cpu().tolist())
            del tensor, f, c
            time.sleep(0.03)
        frames = attach_rms(
            [
                {
                    "t": i * hop,
                    "midi": 69 + 12 * math.log2(f / 440) if f > 0 else None,
                    "confidence": float(c),
                }
                for i, (f, c) in enumerate(zip(frequencies, probabilities))
            ],
            audio,
        )
    else:
        raise ValueError("Unknown melody estimator")
    from f0_validation import repair_pitch_islands, verify_frames

    verified = verify_frames(frames, audio)
    repaired = repair_pitch_islands(frames, audio, hop)
    notes = build_notes(frames, audio, hop, threshold, model["name"], boundaries)
    return {
        "notes": notes,
        "frames": frames,
        "model": model,
        "device": device,
        "elapsedSeconds": time.perf_counter() - started,
        "smoothing": BOUNDARY_REVISIONS[boundaries],
        "peakRssBytes": peak_rss_bytes(),
        "peakCudaBytes": torch.cuda.max_memory_allocated() if device == "cuda" else None,
        "quality": {
            "correctedPitchJumpFrames": repaired,
            "verifiedFrames": verified,
            "voicedFrames": sum(
                f["midi"] is not None and f["confidence"] >= threshold and f["rms"] >= 0.003
                for f in frames
            ),
            "totalFrames": len(frames),
            "lowConfidenceNotes": sum(n["confidence"] < 0.5 for n in notes),
            "lowConfidenceExamples": [
                {k: n[k] for k in ["start", "end", "confidence"]}
                for n in notes
                if n["confidence"] < 0.5
            ][:10],
        },
    }


def build_notes(frames, audio, hop, threshold, model_name, boundaries):
    """Build the guide from verified observations shared by both methods."""
    frequencies = [
        440 * 2 ** ((f["midi"] - 69) / 12) if f["midi"] is not None else 0 for f in frames
    ]
    probabilities = [f["confidence"] for f in frames]
    energies = [f["rms"] for f in frames]
    notes = notes_from_frames(frequencies, probabilities, energies, hop, threshold, minimum=0.04)
    if boundaries == "experimental":
        from note_boundaries import revise_notes, waveform_midi

        # Boundary evidence uses a 10 ms grid even with a 20 ms pitch model.
        evidence = waveform_midi(audio)
        notes, _ = revise_notes(notes, evidence, audio, version=3)
    for note in notes:
        note["generatedBy"] = model_name
        span = frames[round(note["start"] / hop) : round(note["end"] / hop)]
        supported = [
            f
            for f in span
            if f["midi"] is not None
            and f["rms"] >= 0.003
            and f["confidence"] >= (0.97 if f.get("pitch_source") == "yin_verified" else 0.75)
        ]
        model_values = [f.get("model_confidence", f["confidence"]) for f in span]
        waveform = [f["confidence"] for f in span if f.get("pitch_source") == "yin_verified"]
        # A support fraction is not a mean of differently calibrated model probabilities.
        note["confidence"] = len(supported) / max(1, len(span))
        note["confidenceDefinition"] = "supported-fraction-1"
        note["confidenceBySource"] = {
            "modelMean": float(np.mean(model_values)) if model_values else None,
            "waveformPeriodicity": float(np.mean(waveform)) if waveform else None,
        }
        if boundaries == "experimental":
            values = [f["midi"] for f in supported]
            if values:
                note["estimatedPitch"] = float(np.median(values))
    return notes
