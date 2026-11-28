# SPDX-License-Identifier: GPL-3.0-only
"""Versioned lyrics model. Text and phonetic alignment input are independent."""
import math
import re
import unicodedata
from difflib import SequenceMatcher

SCHEMA_VERSION = 1
PIPELINE_VERSION = "1.3.1"


def hiragana(value):
    return "".join(
        chr(ord(c) - 96) if "\u30a1" <= c <= "\u30f6" else c
        for c in unicodedata.normalize("NFKC", value)
    )


def alignment_key(value):
    return "".join(c.lower() for c in hiragana(value) if c.isalnum() or c == "ー")


def finite(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def timed(item):
    return (
        finite(item.get("start")) and finite(item.get("end")) and 0 <= item["start"] < item["end"]
    )


def annotate(lines):
    from sudachipy import dictionary, tokenizer

    tok = dictionary.Dictionary().create()
    mode = tokenizer.Tokenizer.SplitMode.A
    result = []
    for line in lines:
        text = str(line.get("text", ""))
        old = line.get("words", [])
        if old and "".join(w.get("surface", w.get("text", "")) for w in old) == text:
            text = "".join(
                (
                    ("｜" + w.get("surface", w.get("text", "")) + "《" + w["reading"] + "》")
                    if w.get("reading") and w.get("reading_source") in ("manual", "audio_corrected")
                    else w.get("surface", w.get("text", ""))
                )
                for w in old
            )
        chunks, cursor = [], 0
        for m in re.finditer(r"[|｜]([^|｜《\n]+)《([^》]+)》", text):
            chunks.append((text[cursor : m.start()], None))
            chunks.append((m[1], hiragana(m[2])))
            cursor = m.end()
        chunks.append((text[cursor:], None))
        words = []
        for chunk, override in chunks:
            tokens = list(tok.tokenize(chunk, mode))
            pieces = (
                [(chunk, "".join(m.reading_form() for m in tokens), override)]
                if override
                else [(m.surface(), m.reading_form(), None) for m in tokens]
            )
            for surface, reading, supplied in pieces:
                if not surface:
                    continue
                dictionary_reading = hiragana(reading or surface)
                index = len(words)
                previous = (
                    old[index]
                    if index < len(old)
                    and old[index].get("surface", old[index].get("text")) == surface
                    else {}
                )
                chosen = (
                    supplied
                    or (
                        previous.get("reading")
                        if previous.get("reading_source") in ("manual", "audio_corrected")
                        else None
                    )
                    or dictionary_reading
                )
                source = (
                    (
                        previous.get("reading_source")
                        if supplied == previous.get("reading")
                        and previous.get("reading_source") in ("manual", "audio_corrected")
                        else "manual"
                    )
                    if supplied
                    else (
                        previous.get("reading_source", "dictionary")
                        if chosen != dictionary_reading
                        else "dictionary"
                    )
                )
                words.append(
                    {
                        "surface": surface,
                        "text": surface,
                        "dictionary_reading": dictionary_reading,
                        "reading": chosen,
                        "reading_source": source,
                        "alignment_text": alignment_key(
                            chosen if source != "dictionary" else surface
                        ),
                        "phonetic_text": chosen,
                        "start": None,
                        "end": None,
                        "matched": False,
                        "confidence": None,
                        "mora": [],
                        "phonemes": [],
                    }
                )
        out = {**line, "text": "".join(w["surface"] for w in words), "words": words}
        out["ruby"] = [
            {
                "text": w["surface"],
                "reading": w["reading"] if re.search(r"[一-龯々]", w["surface"]) else "",
            }
            for w in words
        ]
        result.append(out)
    return result


def project_units(units, raw_words):
    """Monotone character mapping keeps repeated lyrics in input order.

    Missing text is never evenly filled. A backend word spanning several units
    is identified as a shared boundary, not advertised as exact subword timing.
    """
    wanted = "".join(alignment_key(x) for x in units)
    actual, positions = "", []
    for word in raw_words:
        chars = alignment_key(word.get("word", word.get("text", "")))
        actual += chars
        positions.extend([word] * len(chars))
    mapping = {}
    for block in SequenceMatcher(None, wanted, actual, autojunk=False).get_matching_blocks():
        for i in range(block.size):
            mapping[block.a + i] = positions[block.b + i]
    output, cursor = [], 0
    for unit in units:
        key = alignment_key(unit)
        hits = [mapping.get(i) for i in range(cursor, cursor + len(key))]
        cursor += len(key)
        if not key or any(h is None or not timed(h) for h in hits):
            output.append(None)
            continue
        score = [h.get("probability", h.get("score")) for h in hits]
        if any(not finite(s) for s in score):
            output.append(None)
            continue
        output.append(
            {
                "start": min(h["start"] for h in hits),
                "end": max(h["end"] for h in hits),
                "confidence": max(0, min(1, sum(score) / len(score))),
                "timing_resolution": "backend_word",
            }
        )
    return output


def assign_words(line, spans, offset, threshold, window_end):
    words = line["words"]
    previous_end = offset
    for word, span in zip(words, spans):
        word.update(
            start=None, end=None, matched=False, confidence=span.get("confidence") if span else None
        )
        if not span or span["confidence"] < threshold:
            continue
        start, end = span["start"] + offset, span["end"] + offset
        # Overlapping shared boundaries need human review; do not fabricate a split.
        if start < previous_end - 0.02 or end > window_end + 0.02 or end <= start:
            word["reason"] = "invalid_or_shared_boundary"
            continue
        word.update(
            start=max(offset, start),
            end=min(window_end, end),
            matched=True,
            timing_resolution=span.get("timing_resolution", "backend_word"),
        )
        previous_end = end
    lexical = [w for w in words if w["alignment_text"]]
    matched = [w for w in lexical if w["matched"]]
    line["confidence"] = sum(w["confidence"] or 0 for w in lexical) / max(1, len(lexical))
    line["coverage"] = len(matched) / max(1, len(lexical))
    line["matched"] = bool(matched) and line["coverage"] >= 0.5 and line["confidence"] >= threshold
    line["status"] = (
        "matched"
        if len(matched) == len(lexical) and matched
        else "partial" if matched else "unmatched"
    )
    if not line["matched"]:
        line["start"] = line["end"] = None
    return line
