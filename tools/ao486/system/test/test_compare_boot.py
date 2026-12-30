import json
import unittest
from subprocess import CompletedProcess

import compare_boot as boot


class TestBootComparison(unittest.TestCase):
    @staticmethod
    def run_result(rows, text="A:\\>"):
        return CompletedProcess([], 0, "\n".join(map(json.dumps, rows)), text)

    def setUp(self):
        self.rows = [
            dict.fromkeys(boot.OBSERVATIONS, i + 1) | {"stage": name, "hz": 60, "elapsed_ms": 5}
            for i, name in enumerate(boot.STAGES)
        ]
        self.reference = self.run_result(self.rows)

    def test_ignores_only_host_performance(self):
        rows = [row | {"hz": 93, "elapsed_ms": 2} for row in self.rows]
        boot.compare(self.reference, self.run_result(rows))
        for name in boot.OBSERVATIONS:
            with self.subTest(field=name):
                changed = rows.copy()
                changed[2] = rows[2] | {name: rows[2][name] + 1}
                with self.assertRaisesRegex(ValueError, f"dos {name} differs"):
                    boot.compare(self.reference, self.run_result(changed))

    def test_rejects_incomplete_or_reordered_boot_and_different_screen(self):
        for rows in (self.rows[:-1], self.rows[::-1], [{"stage": name} for name in boot.STAGES]):
            partial = self.run_result(rows)
            with self.assertRaises(ValueError):
                boot.compare(partial, partial)
        with self.assertRaisesRegex(ValueError, "VGA"):
            boot.compare(self.reference, self.run_result(self.rows, "another prompt"))
