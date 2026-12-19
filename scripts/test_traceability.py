import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from check_traceability import check


class MatrixTest(unittest.TestCase):
    def setUp(self) -> None:
        root = TemporaryDirectory()
        self.addCleanup(root.cleanup)
        self.docs = Path(root.name) / "docs"
        (self.docs / "evidence").mkdir(parents=True)
        self.proof = self.docs / "evidence/test.txt"
        self.proof.write_text("test")
        self.row = r"| TMS-05 | 5 | Trips | test | run 'a\|b' | PASS | [prova](evidence/test.txt) | abcd123 | dados |"

    def test_separate_controls(self) -> None:
        contract = "TMS-05, G5, E2E-A, E2E-02, PERF-01, S03"
        matrix = "\n".join(
            self.row.replace("TMS-05", key).replace(
                "PASS", "IN_PROGRESS" if key == "G5" else "PASS"
            )
            for key in contract.split(", ")
        )
        rows, errors = check(contract, matrix, self.docs)
        self.assertEqual(errors, [])
        self.assertEqual(rows["TMS-05"], (5, "PASS"))
        self.assertEqual(len(rows), 6)

    def test_gate_order(self) -> None:
        later = self.row.replace("TMS-05", "G5")
        earlier = later.replace("G5 | 5", "G4 | 4").replace("PASS", "IN_PROGRESS")
        _, errors = check("G4 G5", earlier + "\n" + later, self.docs)
        self.assertEqual(errors, ["Gate G5 sem aprovação do anterior"])

    def test_malformed_cells(self) -> None:
        for edit in (
            self.row.replace(r"\|", "|"),
            self.row.replace("PASS", "MAYBE"),
            self.row.replace("abcd123", "HEAD"),
            self.row.replace("Trips", "—"),
        ):
            with self.subTest(edit=edit):
                self.assertTrue(check("TMS-05", edit, self.docs)[1])

    def test_unique_and_complete(self) -> None:
        _, errors = check("TMS-07", self.row + "\n" + self.row, self.docs)
        self.assertEqual(len(errors), 3)
        self.assertTrue(
            check(
                "G5", self.row.replace("TMS-05", "G5").replace(" 5 ", " 4 "), self.docs
            )[1]
        )

    def test_proof_required(self) -> None:
        self.proof.write_text("")
        self.assertTrue(check("TMS-05", self.row, self.docs)[1])
        self.assertTrue(
            check("TMS-05", self.row.replace("test.txt", "absent.txt"), self.docs)[1]
        )
        (self.docs / "other").write_text("test")
        _, errors = check("TMS-05", self.row.replace("test.txt", "../other"), self.docs)
        self.assertTrue(errors)


if __name__ == "__main__":
    unittest.main()
