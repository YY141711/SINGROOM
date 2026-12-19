# SPDX-License-Identifier: GPL-3.0-only
"""Offline listening-score baseline. Hold out entire songs, print fitted coefficients after evaluation."""
import sys
import zipfile
from pathlib import Path
import xml.etree.ElementTree as ET

import numpy as np
import soundfile as sf
from scipy.stats import spearmanr
from scipy.signal import resample_poly

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "alignment"))
from listening import extract


def ratings(path):
    with zipfile.ZipFile(path) as book:
        strings = [s.text for s in ET.fromstring(book.read("xl/sharedStrings.xml")).findall(".//{*}t")]
        rows = ET.fromstring(book.read("xl/worksheets/sheet1.xml")).findall(".//{*}row")
        for row in rows[1:]:
            cells = {c.get("r")[0]: c.findtext("{*}v") for c in row.findall("{*}c")}
            song = strings[int(cells["A"])] if row[0].get("t") == "s" else cells["A"]
            yield song + "-" + cells["C"], np.mean([float(cells[k]) for k in "DEFGH"])


def features(path):
    # Sample 40 ms every 100 ms. This measures the recording, including any backing.
    with sf.SoundFile(path) as audio:
        rate = audio.samplerate
        data = audio.read(rate * 150, dtype="float32", always_2d=True).mean(axis=1)
    return extract(resample_poly(data, 16000, rate))


def main(root):
    labels = dict(ratings(root / "ratings.xlsx"))
    samples = []
    for path in sorted(root.glob("*-*.wav")):
        if path.stem in labels:
            x = features(path)
            if x is not None:
                samples.append((path.stem.split("-")[0], labels[path.stem], x))
    groups, y, x = map(np.asarray, zip(*samples))
    pred = np.zeros(len(y))
    baseline = np.zeros(len(y))
    if len(set(groups)) < 3:
        raise ValueError("Need three or more songs")
    for group in sorted(set(groups)):
        train = groups != group
        z = (x - x[train].mean(0)) / np.maximum(x[train].std(0), 1e-6)
        mean = y[train].mean()
        weights = np.linalg.solve(z[train].T @ z[train] + 10 * np.eye(x.shape[1]),
                                  z[train].T @ (y[train] - mean))
        pred[~train] = mean + z[~train] @ weights
        baseline[~train] = mean
    z = (x - x.mean(0)) / x.std(0)
    weights = np.linalg.solve(z.T @ z + 10 * np.eye(x.shape[1]), z.T @ (y - y.mean()))
    print("center", x.mean(0).tolist(), "scale", x.std(0).tolist(),
          "weights", weights.tolist(), "bias", y.mean())
    print(len(y), len(set(groups)), "rho", spearmanr(y, pred)[0],
          "MAE", abs(y - pred).mean(), "mean baseline", abs(y - baseline).mean())


if __name__ == "__main__":
    main(Path(sys.argv[1]))
