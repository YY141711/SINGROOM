# SPDX-License-Identifier: GPL-3.0-only
import unittest
from types import SimpleNamespace
from unittest.mock import patch
import worker


class Resources(unittest.TestCase):
    def test_default_memory_limit_and_threads(self):
        calls = []
        torch = SimpleNamespace(
            set_num_threads=lambda n: calls.append(("threads", n)),
            cuda=SimpleNamespace(
                set_per_process_memory_fraction=lambda n: calls.append(("memory", n))
            ),
        )
        self.assertEqual(worker.resource_limits({}, torch, "cuda"), 50)
        self.assertIn(("memory", 0.5), calls)
        self.assertTrue(1 <= calls[0][1] <= 4)
        with self.assertRaises(ValueError):
            worker.resource_limits({"duty_percent": 0}, torch, "cuda")

    def test_duty_scheduling_retains_alignment_result(self):
        backend = SimpleNamespace(align=lambda a, u: ["matched"])
        with (
            patch.object(worker.time, "monotonic", side_effect=[0, 2]),
            patch.object(worker.time, "sleep") as sleep,
        ):
            self.assertEqual(worker.Budgeted(backend, "cpu", 50).align([], []), ["matched"])
            sleep.assert_called_once_with(2)

    def test_internal_scheduling_does_not_double_sleep(self):
        backend = SimpleNamespace(align=lambda a, u: ["matched"], scheduled_internally=True)
        with (
            patch.object(worker.time, "monotonic", side_effect=[0, 2]),
            patch.object(worker.time, "sleep") as sleep,
        ):
            self.assertEqual(worker.Budgeted(backend, "cpu", 50).align([], []), ["matched"])
            sleep.assert_not_called()
