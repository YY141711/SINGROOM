# SPDX-License-Identifier: GPL-3.0-only
"""Optional vocal note boundary refinement, using the captured waveform."""
import math

import numpy as np
from f0_validation import periodic_pitch


def attacks(audio, rate, hop, version=1):
    """Find isolated envelope dips followed by a new onset on the vocal stem."""
    step = round(rate * hop)
    frames = np.lib.stride_tricks.sliding_window_view(np.pad(audio, (step, step)), 2 * step)
    frames = frames[::step]
    rms = np.sqrt(np.mean(frames**2, axis=1))
    spectrum = np.abs(np.fft.rfft(frames * np.hanning(2 * step), axis=1))[:, 1:]
    spectrum /= np.maximum(np.sum(spectrum, axis=1, keepdims=True), 1e-10)
    flux = np.r_[0, np.maximum(np.diff(spectrum, axis=0), 0).sum(axis=1)]
    windows = []
    for i in range(8, len(rms) - 10):
        if not (rms[i] < rms[i - 1] and rms[i] <= rms[i + 1]):
            continue
        before = float(np.max(rms[i - 8 : i - 2]))
        after = float(np.max(rms[i + 3 : i + 10]))
        shoulders = min(before, after)
        allowed_dip = 0.58 if version == 1 else 0.78
        if shoulders < 0.004 or rms[i] > allowed_dip * shoulders:
            continue
        recovery = rms[i + 1 : i + 11]
        onset = i + 1 + int(np.argmax(recovery >= 0.8 * after))
        # Tremolo often makes an envelope dip without changing the spectrum.
        change = float(np.max(flux[onset - 1 : onset + 6]))
        local = float(np.median(flux[i - 8 : i + 10]))
        required = 0.22 if version == 1 or rms[i] <= 0.58 * shoulders else max(0.23, 2.1 * local)
        if version == 3 and rms[i] <= 0.72 * shoulders:
            required = min(required, max(0.16, 2.15 * local))
        if rms[i] > 0.26 * shoulders and change < required:
            continue
        windows.append((i, onset))
    # A periodic train of similarly spaced dips can be amplitude modulation.
    return [
        onset
        for index, (valley, onset) in enumerate(windows)
        if not periodic_valley(windows, index, valley, hop)
    ]


def periodic_valley(windows, index, valley, hop):
    if index == 0 or index + 1 == len(windows):
        return False
    left = (valley - windows[index - 1][0]) * hop
    right = (windows[index + 1][0] - valley) * hop
    return 0.09 <= min(left, right) and max(left, right) <= 0.29 and abs(left - right) <= 0.035


def waveform_midi(audio, rate=16000, hop=0.01):
    """Auxiliary pitch evidence, independent of the proposed notes."""
    centers = range(0, len(audio), round(rate * hop))
    midi = np.full(len(centers), np.nan)
    for index, center in enumerate(centers):
        evidence = periodic_pitch(audio[max(0, center - 512) : center + 512], rate)
        if evidence is not None and evidence[1] >= 0.90:
            midi[index] = 69 + 12 * math.log2(evidence[0] / 440)
    return midi


def revise_notes(notes, midi, audio, rate=16000, hop=0.01, version=1):
    """Keep supported chromatic transitions, smooth short glides, then split re-attacks."""
    onset_frames = attacks(audio, rate, hop, version)
    hold = 0.075 if version == 1 else 0.045
    notes = merge_transient_excursions(notes, midi, onset_frames, hop, hold)
    revised = []
    for original in notes:
        n = dict(original)
        if revised:
            previous = revised[-1]
            left_len = previous["end"] - previous["start"]
            right_len = n["end"] - n["start"]
            boundary = round(n["start"] / hop)
            near = midi[max(0, boundary - 2) : boundary + 3]
            measured = np.isfinite(near).all() and len(near) >= 3
            if (
                -0.001 <= n["start"] - previous["end"] <= 0.015
                and abs(n["midi"] - previous["midi"]) == 1
                and min(left_len, right_len) <= 0.30
                and max(left_len, right_len) >= max(0.20, 1.3 * min(left_len, right_len))
                and measured
                and float(np.max(np.abs(np.diff(near)))) <= 0.45
                and not any(abs(j - boundary) <= 4 for j in onset_frames)
                and not pitch_plateau(midi, previous if left_len < right_len else n, hop, hold)
            ):
                keep = n if right_len >= left_len else previous
                revised[-1] = {**keep, "start": previous["start"], "end": n["end"]}
                continue
        revised.append(n)

    output = []
    split_frames = []
    spacing = (7, 6) if version >= 2 else (10, 9)
    for note in revised:
        left = round(note["start"] / hop)
        right = round(note["end"] / hop)
        for onset in onset_frames:
            if not left + spacing[0] <= onset <= right - spacing[1] or not same_pitch(
                midi, onset, note["midi"], left, right, version
            ):
                continue
            t = round(onset * hop, 4)
            output.append({**note, "start": round(left * hop, 4), "end": t})
            split_frames.append(t)
            left = onset
        output.append({**note, "start": round(left * hop, 4)})
    return output, split_frames


def merge_transient_excursions(notes, midi, onset_frames, hop, hold):
    """A brief step away and back can be one wavy note; keep clear new attacks."""
    output = []
    i = 0
    while i < len(notes):
        left = notes[i]
        if i + 2 < len(notes):
            middle, right = notes[i + 1 : i + 3]
            begin, end = round(middle["start"] / hop), round(middle["end"] / hop)
            if (
                left["midi"] == right["midi"]
                and abs(left["midi"] - middle["midi"]) == 1
                and abs(left["end"] - middle["start"]) <= 0.015
                and abs(middle["end"] - right["start"]) <= 0.015
                and middle["end"] - middle["start"] <= 0.16
                and not any(begin - 4 <= frame <= end + 4 for frame in onset_frames)
                and not pitch_plateau(midi, middle, hop, hold)
            ):
                output.append({**left, "end": right["end"]})
                i += 3
                continue
        output.append(left)
        i += 1
    return output


def same_pitch(midi, onset, target, left, right, version):
    before = midi[onset - 8 : onset - 2]
    after = midi[onset + 2 : onset + 8]
    if version == 3:
        # An interruption can occupy the close window. Look for the nearest
        # reliable frames while keeping each comparison inside the note.
        before = midi[max(left, onset - 16) : onset - 1]
        before = before[np.isfinite(before)][-6:]
        after = midi[onset + 1 : min(right, onset + 10)]
        after = after[np.isfinite(after)][:6]
    if np.isfinite(before).sum() < 3 or np.isfinite(after).sum() < 4:
        return False
    a, b = np.nanmedian(before), np.nanmedian(after)
    return abs(a - b) <= 0.65 and max(abs(a - target), abs(b - target)) <= 0.8


def pitch_plateau(midi, note, hop, hold):
    start = round(note["start"] / hop)
    end = round(note["end"] / hop)
    # Preserve even a brief real note when its pitch remains near its center.
    run = 0
    for value in midi[start:end]:
        run = run + 1 if abs(value - note["midi"]) <= 0.25 else 0
        if run >= math.ceil(hold / hop):
            return True
    return False
