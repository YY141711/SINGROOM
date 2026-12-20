# SPDX-License-Identifier: GPL-3.0-only
"""Attenuate accompaniment that is also present in the separated vocal stem."""
import tempfile
from pathlib import Path

import numpy as np


REVISION = "coherent-accompaniment-1"


def _local_mean(values, radius):
    padded = np.pad(values, ((radius, radius), (0, 0), (0, 0)), mode="edge")
    total = np.concatenate((np.zeros_like(padded[:1]), np.cumsum(padded, axis=0)))
    width = 2 * radius + 1
    return (total[width:] - total[:-width]) / width


def suppress_leakage(vocals, accompaniment, rate):
    """Use local phase agreement and relative stem energy, per frequency bin.

    A matching pitch in both stems is insufficient evidence: an independent
    voice can share the same note while retaining its own phase and harmonics.
    """
    frame = 2048 if rate >= 32000 else 1024
    step = frame // 4
    window = np.hanning(frame)[None, :, None]

    def spectra(samples):
        padded = np.pad(samples, ((frame, frame), (0, 0)))
        frames = np.lib.stride_tricks.sliding_window_view(padded, frame, axis=0)
        return np.fft.rfft(frames[::step].swapaxes(1, 2) * window, axis=1)

    vocal, backing = spectra(vocals), spectra(accompaniment)
    radius = max(2, round(0.12 * rate / step))
    voice_power = np.maximum(0, _local_mean(np.abs(vocal) ** 2, radius))
    backing_power = np.maximum(0, _local_mean(np.abs(backing) ** 2, radius))
    cross = _local_mean(vocal * backing.conj(), radius)
    coherence = np.abs(cross) ** 2 / (voice_power * backing_power + 1e-12)
    dominance = voice_power / (backing_power + 1e-12)

    # Keep bins where voice and backing contribute comparable power. A gradual
    # transition protects voice onsets and independently moving partials.
    gate = np.clip((coherence - 0.72) / 0.22, 0, 1)
    gate *= np.clip((0.40 - dominance) / 0.30, 0, 1)
    predicted = cross / (backing_power + 1e-12) * backing
    capped = np.minimum(1, np.abs(vocal) / (np.abs(predicted) + 1e-8))
    cleaned = vocal - 0.97 * gate * capped * predicted

    output = np.zeros((len(vocals) + frame * 2, vocals.shape[1]), dtype=np.float64)
    weights = np.zeros(len(output), dtype=np.float64)
    for index, samples in enumerate(np.fft.irfft(cleaned, n=frame, axis=1) * window):
        start = index * step
        output[start : start + frame] += samples
        weights[start : start + frame] += window[0, :, 0] ** 2
    selected = slice(frame, frame + len(vocals))
    return (output[selected] / np.maximum(weights[selected, None], 1e-8)).astype(np.float32)


def clean_file(vocals, accompaniment, destination):
    """Process aligned stereo stems in overlapping, bounded-size blocks."""
    import soundfile as sf

    with sf.SoundFile(vocals) as voice, sf.SoundFile(accompaniment) as backing:
        rate = voice.samplerate
        if (rate, voice.channels, len(voice)) != (backing.samplerate, backing.channels, len(backing)):
            return False
        with tempfile.NamedTemporaryFile(dir=destination.parent, suffix=".wav", delete=False) as file:
            temp = Path(file.name)
        try:
            with sf.SoundFile(temp, "w", rate, voice.channels, subtype="PCM_16") as output:
                block = rate * 8
                context = rate // 3
                for start in range(0, len(voice), block):
                    left = max(0, start - context)
                    size = min(len(voice), start + block + context) - left
                    voice.seek(left)
                    backing.seek(left)
                    cleaned = suppress_leakage(
                        voice.read(size, dtype="float32", always_2d=True),
                        backing.read(size, dtype="float32", always_2d=True),
                        rate,
                    )
                    output.write(cleaned[start - left : start - left + block])
            temp.replace(destination)
        finally:
            temp.unlink(missing_ok=True)
    return True
