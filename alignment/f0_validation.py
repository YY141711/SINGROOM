# SPDX-License-Identifier: GPL-3.0-only
"""Waveform-periodicity verification for optional offline model estimates.

This has no reference MIDI input. Never pull a measured pitch toward a score.
The lightweight live implementation stays in engine.pitch; test vectors cover both.
"""
import math
import numpy as np

REVISION = "yin-3"


def periodic_pitch(samples, rate=16000):
    x = np.asarray(samples, dtype=np.float64)
    if len(x) < 512:
        return None
    x = x - np.mean(x)
    low, high = max(3, rate // 4000), min(rate // 40, len(x) // 2 - 1)
    span = len(x) - high
    power = np.concatenate(([0.0], np.cumsum(x * x)))
    correlation = np.correlate(x, x[:span], mode="valid")
    shifts = np.arange(1, high + 1)
    difference = np.maximum(
        0, power[span] + power[shifts + span] - power[shifts] - 2 * correlation[shifts]
    )
    cumulative = np.cumsum(difference)
    normalized = np.ones(high + 1)
    normalized[1:] = np.divide(
        difference * shifts, cumulative, out=np.ones(high), where=cumulative > 1e-12
    )
    lag = None
    for i in range(low, high):
        if normalized[i] < 0.18:
            while i + 1 <= high and normalized[i + 1] < normalized[i]:
                i += 1
            lag = i
            break
    if lag is None:
        return None
    left, center, right = normalized[lag - 1], normalized[lag], normalized[min(high, lag + 1)]
    denominator = 2 * (left - 2 * center + right)
    fraction = (left - right) / denominator if denominator else 0
    hz = rate / (lag + max(-1, min(1, fraction)))
    return hz, float(1 - center), normalized


def verify_frames(frames, audio, rate=16000, progress=None):
    verified = 0
    for index, frame in enumerate(frames):
        if progress and index % 250 == 0:
            progress(index / max(1, len(frames)))
        if frame["rms"] < 0.003:
            continue
        center = round(frame["t"] * rate)
        sample = audio[max(0, center - 1024) : min(len(audio), center + 1024)]
        candidate = periodic_pitch(sample, rate)
        if candidate is None:
            spectrum = np.abs(np.fft.rfft((sample - np.mean(sample)) * np.hanning(len(sample))))
            flatness = np.exp(np.mean(np.log(spectrum + 1e-10))) / (np.mean(spectrum) + 1e-10)
            if flatness > 0.75:
                frame["model_midi"] = frame["midi"]
                frame["model_confidence"] = frame["confidence"]
                frame["midi"] = None
                frame["confidence"] = 0
                frame["pitch_source"] = "aperiodic"
            continue
        if candidate[1] < 0.97:
            continue
        hz, confidence, difference = candidate
        original = frame["midi"]
        period = round(rate / (440 * 2 ** ((original - 69) / 12))) if original is not None else -1
        mismatch = difference[period] if 0 < period < len(difference) else 1
        if frame["confidence"] < 0.85 or mismatch > 0.1:
            frame["model_midi"] = original
            frame["model_confidence"] = frame["confidence"]
            frame["midi"] = 69 + 12 * math.log2(hz / 440)
            frame["confidence"] = confidence
            frame["pitch_source"] = "yin_verified"
            verified += 1
    if progress:
        progress(1)
    return verified


def repair_pitch_islands(frames, audio, hop, rate=16000):
    """Correct a brief out-and-back jump only when the short waveform supports the original pitch."""
    flank = max(2, round(0.06 / hop))
    limit = max(1, round(0.11 / hop))
    pitches = [f["midi"] if f["rms"] >= 0.003 else None for f in frames]
    corrected = 0
    first = flank
    while first + flank < len(pitches):
        left = pitches[first - flank : first]
        value = pitches[first]
        if value is None or None in left or abs(value - left[-1]) < 4:
            first += 1
            continue
        anchor = float(np.median(left))
        end = first
        while end < len(pitches) and end - first <= limit:
            if pitches[end] is None or abs(pitches[end] - anchor) < 4:
                break
            end += 1
        right = pitches[end : end + flank]
        if (
            not 0 < end - first <= limit
            or len(right) != flank
            or None in right
            or any(abs(p - anchor) > 0.9 for p in left + right)
        ):
            first = max(first + 1, end)
            continue
        verified = []
        for frame in frames[first:end]:
            center = round(frame["t"] * rate)
            half = round(0.024 * rate)
            candidate = periodic_pitch(audio[max(0, center - half) : center + half], rate)
            if candidate and candidate[1] >= 0.94:
                hz, confidence, _ = candidate
                verified.append((69 + 12 * math.log2(hz / 440), confidence))
            else:
                verified.append(None)
        matches = [p for p in verified if p is not None and abs(p[0] - anchor) <= 0.9]
        contrary = any(p is not None and abs(p[0] - anchor) > 1.8 for p in verified)
        if len(matches) >= math.ceil(len(verified) * 0.6) and not contrary:
            for frame, observation in zip(frames[first:end], verified):
                if observation is None or abs(observation[0] - anchor) > 0.9:
                    continue
                frame.setdefault("model_midi", frame["midi"])
                frame.setdefault("model_confidence", frame["confidence"])
                frame["midi"], frame["confidence"] = observation
                frame["pitch_source"] = "yin_verified"
                corrected += 1
        first = end
    return corrected
