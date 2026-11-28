# SPDX-License-Identifier: GPL-3.0-only
"""Optional mid/side spectral mask; not a trained lead/backing separator.

Centred backing vocals cannot be distinguished from centred lead. Preserve
the original vocals alongside this preview and never silently enable it.
"""
import numpy as np

LEAD_VERSION = "mid-side-1"


def center_focus(audio, frame=2048, hop=512):
    audio = np.asarray(audio, dtype=np.float32)
    if audio.ndim != 2 or audio.shape[1] < 2:
        return audio.copy(), False
    # Frame processing keeps memory bounded even for long songs.
    window = np.hanning(frame).astype(np.float32)
    padded = np.pad(audio[:, :2], ((frame, frame), (0, 0)))
    output = np.zeros(len(padded), dtype=np.float32)
    weight = np.zeros(len(padded), dtype=np.float32)
    for start in range(0, len(padded) - frame + 1, hop):
        spectrum = np.fft.rfft(padded[start : start + frame] * window[:, None], axis=0)
        mid = (spectrum[:, 0] + spectrum[:, 1]) * 0.5
        side = (spectrum[:, 0] - spectrum[:, 1]) * 0.5
        gain = np.clip(np.abs(mid) / (np.abs(mid) + 2 * np.abs(side) + 1e-8), 0.08, 1)
        output[start : start + frame] += (
            np.fft.irfft(mid * gain, n=frame).astype(np.float32) * window
        )
        weight[start : start + frame] += window**2
    result = output[frame : frame + len(audio)] / np.maximum(
        weight[frame : frame + len(audio)], 1e-8
    )
    return result, True


def focus_file(source, destination):
    import soundfile as sf

    audio, rate = sf.read(source, dtype="float32", always_2d=True)
    result, applied = center_focus(audio)
    sf.write(destination, result, rate, subtype="PCM_16")
    return applied
