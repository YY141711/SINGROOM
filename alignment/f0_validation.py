# SPDX-License-Identifier: GPL-3.0-only
"""Waveform-periodicity verification for optional offline model estimates.

This has no reference MIDI input. Never pull a measured pitch toward a score.
The lightweight live implementation stays in engine.pitch; test vectors cover both.
"""
import math
import numpy as np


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
