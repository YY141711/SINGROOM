# SPDX-License-Identifier: GPL-3.0-only
import unittest
from schema import annotate, assign_words, project_units, timed


class SchemaTests(unittest.TestCase):
    def test_special_reading_retains_dictionary(self):
        c = annotate([{"text": "｜未来《あした》へ進もう"}])[0]
        w = c["words"][0]
        self.assertEqual(
            (w["surface"], w["dictionary_reading"], w["reading"], w["reading_source"]),
            ("未来", "みらい", "あした", "manual"),
        )
        self.assertEqual(c["text"], "未来へ進もう")
        self.assertIsNone(w["start"])

    def test_repeated_units_are_monotone(self):
        spans = project_units(
            ["きみ", "きみ"],
            [
                {"word": "きみ", "start": 1, "end": 2, "probability": 0.9},
                {"word": "きみ", "start": 8, "end": 9, "probability": 0.8},
            ],
        )
        self.assertEqual([x["start"] for x in spans], [1, 8])

    def test_explicit_multi_token_reading_survives_reanalysis(self):
        c = annotate([{"text": "｜青い空《せかい》へ"}])[0]
        again = annotate([c])[0]
        self.assertEqual(again["words"][0]["surface"], "青い空")
        self.assertEqual(again["words"][0]["reading"], "せかい")

    def test_missing_word_is_not_interpolated(self):
        self.assertEqual(
            project_units(
                ["きみ", "そら"], [{"word": "きみ", "start": 1, "end": 2, "probability": 0.9}]
            )[1],
            None,
        )

    def test_low_confidence_unmatched(self):
        c = annotate([{"text": "未来", "start": 10, "end": 12}])[0]
        assign_words(c, [{"start": 0, "end": 1, "confidence": 0.1}], 10, 0.35, 12)
        self.assertFalse(c["matched"])
        self.assertIsNone(c["start"])
        self.assertIsNone(c["words"][0]["start"])

    def test_overlapping_backend_units_need_review(self):
        c = annotate([{"text": "君と", "start": 10, "end": 12}])[0]
        assign_words(
            c,
            [
                {"start": 0, "end": 1, "confidence": 0.9},
                {"start": 0.5, "end": 1.3, "confidence": 0.9},
            ],
            10,
            0.35,
            12,
        )
        self.assertEqual(c["status"], "partial")
        self.assertIsNone(c["words"][1]["start"])


if __name__ == "__main__":
    unittest.main()
