from tempfile import NamedTemporaryFile
import unittest

from check_traceability import ROOT, committed_evidence, validate


class RegisterTest(unittest.TestCase):
    plan = (
        ROOT / "Atlas_Digital_Twin_Engine_Advanced_3D_Implementation_Plan.md"
    ).read_text()
    register = (ROOT / "docs/3d/TRACEABILITY.md").read_text()

    def test_register(self):
        states, errors = validate(self.plan, self.register)
        self.assertFalse(errors)
        self.assertEqual(sum(key.startswith("G3D-") for key in states), 19)
        self.assertIn("SEC3D-04", states)
        self.assertIn("PERF3D-12", states)

    def test_missing_duplicate_and_invalid(self):
        for key in ("", "G3D-02", "G3D-99"):
            with self.subTest(key=key):
                changed = self.register.replace("| G3D-01 |", f"| {key} |")
                self.assertTrue(validate(self.plan, changed)[1])

    def test_ignored_or_uncommitted_files_are_not_evidence(self):
        with NamedTemporaryFile(dir=ROOT / "docs/evidence") as file:
            file.write(b"not a committed artifact")
            file.flush()
            self.assertFalse(committed_evidence(file.name.removeprefix(str(ROOT) + "/")))
        self.assertFalse(committed_evidence("docs/evidence/../STATUS.md"))
        self.assertFalse(committed_evidence("docs/STATUS.md"))

    def test_pass_needs_successful_exit(self):
        for result in ("exit 1", "exit 01", "sem execução"):
            with self.subTest(result=result):
                changed = self.register.replace("exit 0", result)
                errors = validate(self.plan, changed)[1]
                self.assertIn("G3D-00 sem registro de saída zero", errors)

    def test_unsubstantiated_pass(self):
        changed = self.register.splitlines()
        rows = [
            "| G3D-00 | 3D-00 | auditoria | sem SHA | sem evidência | PASS |"
            if line.startswith("| G3D-00 |")
            else line
            for line in changed
        ]
        self.assertTrue(validate(self.plan, "\n".join(rows))[1])


if __name__ == "__main__":
    unittest.main()
