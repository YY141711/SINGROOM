# SPDX-License-Identifier: GPL-3.0-only
"""Optional Sudachi only: no torch/model/network needed for Japanese readings."""
import json, sys
from schema import annotate

request = json.load(sys.stdin)
if (
    not isinstance(request, list)
    or len(request) > 1000
    or any(not isinstance(s, str) or len(s) > 5000 for s in request)
):
    raise ValueError("読みの入力が長すぎます")
lines = annotate([{"text": s} for s in request])
json.dump(
    [
        {
            "text": line["text"],
            "ruby": [
                {"text": w["surface"], "reading": w.get("reading", "")} for w in line["words"]
            ],
            "reading": "".join(w.get("reading") or w["surface"] for w in line["words"]),
        }
        for line in lines
    ],
    sys.stdout,
    ensure_ascii=False,
)
