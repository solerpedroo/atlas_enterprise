"""Check the G5 result reader with historical, sanitized lab output."""

import json
from pathlib import Path
import runpy
from tempfile import TemporaryDirectory
import unittest

ROOT = Path(__file__).resolve().parents[1]
READER = runpy.run_path(str(ROOT / "scripts/accept-g5"))
REPORT = runpy.run_path(str(ROOT / "scripts/report-g5"))
PROOFS = ROOT / "docs/evidence/wave-05"


class EvidenceTest(unittest.TestCase):
    def setUp(self):
        lab = TemporaryDirectory()
        self.addCleanup(lab.cleanup)
        self.base = Path(lab.name)
        self.log = self.base / "run.log"
        self.result = self.base / "result.json"

    def extract(self, proof):
        lines = (PROOFS / proof).read_text().splitlines()
        first = next(
            i
            for i, line in enumerate(lines)
            if line.startswith(("Armazém ", "TMS-03 ")) and len(line.split()[1]) == 40
        )
        self.log.write_text("\n".join(lines[first:]) + "\n")
        return lines[first].split()[1]

    def test_matching_case_revision_and_unchanged_output(self):
        for name, source in (
            ("regional", "kit-regional-e32136c.txt"),
            ("partial", "kit-schedule-99999be.txt"),
            ("multi", "kit-double-f65a657.txt"),
            ("driver", "kit-driver-05e27a3.txt"),
            ("depot", "kit-successor-586100b.txt"),
        ):
            with self.subTest(case=name):
                revision = self.extract(source)
                facts = READER["facts"](name, self.log, revision)
                self.result.write_text(json.dumps({"exit": 0, "facts": facts}))
                self.assertTrue(READER["result"](name, self.base, revision))
                summary = "\n".join(REPORT["summarize"](name, self.base, revision))
                self.assertIn(facts["sha256"], summary)
                self.assertIn(f"{facts['tests']} testes de navegador", summary)
                self.assertNotIn("atlas_test_", summary)
                self.assertNotIn("/home/", summary)
                self.assertFalse(READER["result"]("road", self.base, revision))
                self.assertFalse(READER["result"](name, self.base, "0" * 40))
                self.log.write_text(self.log.read_text() + "\n")
                self.assertFalse(READER["result"](name, self.base, revision))
                with self.assertRaises(ValueError):
                    REPORT["summarize"](name, self.base, revision)

    def test_missing_incomplete_and_unsuccessful_results(self):
        revision = self.extract("kit-regional-e32136c.txt")
        facts = READER["facts"]("regional", self.log, revision)
        self.assertFalse(READER["result"]("regional", self.base, revision))
        for data in ("{", "{}", json.dumps({"exit": 1, "facts": facts})):
            self.result.write_text(data)
            self.assertFalse(READER["result"]("regional", self.base, revision))

    def test_approved_plan_without_delivery_is_not_a_completed_route(self):
        revision = self.extract("attempts-ba77cdb.txt")
        with self.assertRaises(ValueError):
            READER["facts"]("road", self.log, revision)


if __name__ == "__main__":
    unittest.main()
