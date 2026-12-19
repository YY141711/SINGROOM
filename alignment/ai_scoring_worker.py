# SPDX-License-Identifier: GPL-3.0-only
"""Private local recording -> measured PESTO frames. No transcription/downloads."""
import json
import sys
import wave
from pathlib import Path

from pesto_backend import infer


def read_pcm(file):
    import numpy as np

    with wave.open(str(file), "rb") as source:
        if (
            source.getnchannels() != 1
            or source.getsampwidth() != 2
            or source.getframerate() != 16000
            or not 0 < source.getnframes() <= 16000 * 600
            or source.getcomptype() != "NONE"
        ):
            raise ValueError("Expected mono 16 kHz PCM, up to 10 minutes")
        count = source.getnframes()
        data = source.readframes(count)
        if len(data) != count * 2:
            raise ValueError("Incomplete recording")
    return np.frombuffer(data, dtype="<i2").astype(np.float32) / 32768


def attach_rms(frames, audio, rate=16000):
    import numpy as np

    # PESTO amplitude is not calibrated PCM RMS. Measure the input independently.
    squares = np.concatenate(([0.0], np.cumsum(audio.astype(np.float64) ** 2)))
    for frame in frames:
        center = round(frame["t"] * rate)
        left, right = max(0, center - 320), min(len(audio), center + 320)
        frame["rms"] = float(((squares[right] - squares[left]) / max(1, right - left)) ** 0.5)
    return frames


def main(request_file):
    request = json.loads(Path(request_file).read_text(encoding="utf-8"))

    def progress(value=0, stage="pitch"):
        print("SINGROOM_AI:" + json.dumps({"progress": value, "stage": stage}), flush=True)

    progress(0, "loading")
    audio = read_pcm(request["audio"])
    result = infer(
        audio,
        16000,
        request["checkpoint"],
        request["sha256"],
        request.get("device", "cpu"),
        lambda value: progress(value * 0.8),
    )
    result["frames"] = attach_rms(result["frames"], audio)
    from f0_validation import verify_frames

    result["verified_frames"] = verify_frames(
        result["frames"], audio, progress=lambda value: progress(0.8 + 0.18 * value, "verification")
    )
    result["duration_seconds"] = len(audio) / 16000
    try:
        from listening import predict

        result["listening"] = predict(audio)
    except Exception as error:
        # Optional prototype must never discard valid pitch observations.
        print("Listening preview skipped:", type(error).__name__, file=sys.stderr)
    Path(request["output"]).write_text(json.dumps(result, allow_nan=False), encoding="utf-8")


if __name__ == "__main__":
    try:
        main(sys.argv[-1])
        if "--queue" in sys.argv:
            print("SINGROOM_COMPLETE", flush=True)
            for line in sys.stdin.buffer:
                main(json.loads(line))
                print("SINGROOM_COMPLETE", flush=True)
    except Exception as error:
        print(type(error).__name__ + ": " + str(error), file=sys.stderr)
        sys.exit(1)
