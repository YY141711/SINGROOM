# SPDX-License-Identifier: GPL-3.0-only
import numpy as np


def extract(data, rate=16000):
    if len(data) < rate:
        return None
    windows = np.lib.stride_tricks.sliding_window_view(data, rate // 25)[::rate // 10, ::4]
    windows = windows - windows.mean(axis=1, keepdims=True)
    size = 2 * windows.shape[1]
    power = abs(np.fft.rfft(windows, n=size)) ** 2
    ac = np.fft.irfft(power, n=size)
    db = 10 * np.log10(1e-10 + ac[:, 0] / windows.shape[1])
    active = db > np.percentile(db, 95) - 25
    lags = ac[:, rate // 3600:rate // 300]
    strength = lags.max(axis=1) / np.maximum(ac[:, 0], 1e-8)
    pitch = 12 * np.log2(rate / 4 / (lags.argmax(axis=1) + rate // 3600))
    voiced = active & (strength > 0.4)
    steps = abs(np.diff(pitch))[voiced[1:] & voiced[:-1]]
    if len(steps) < 10:
        return None
    return [strength[active].mean(), voiced.sum() / active.sum(),
            np.percentile(db[active], 90) - np.percentile(db[active], 10),
            np.median(steps), (steps > 4).mean()]


# VocalVerse, 50 recordings at 16 kHz. See scripts/benchmark-listening.py.
def predict(audio):
    if len(audio) < 16000 * 5:
        return None
    x = extract(audio[:16000 * 150])
    if x is None or not np.isfinite(x).all():
        return None
    center = [0.773659, 0.922243, 14.454524, 0.795984, 0.165399]
    scale = [0.035941, 0.027795, 2.398197, 0.407304, 0.077658]
    weights = [0.019283, -0.034309, -0.107147, -0.185759, -0.089303]
    z = np.clip((np.asarray(x) - center) / scale, -3, 3)
    return float(np.clip(2.832 + z @ weights, 1, 5))


