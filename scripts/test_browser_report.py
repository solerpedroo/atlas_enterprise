import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from browser_report import redact, sanitize


class ReportTest(unittest.TestCase):
    def test_failure_output(self):
        os.environ["DEMO_PASSWORD"] = "discard-example"
        token = "eyJ" + "a" * 25 + ".payload.signature"
        samples = [
            "Authorization: Bearer " + token,
            "Exemplo " + token,
            '  "refresh_token": "example"',
            "cookie: session=example",
            "discard-example",
            "authorization: Basic example",
            "Bearer example",
        ]
        with TemporaryDirectory() as directory:
            report = Path(directory) / "error-context.md"
            report.write_text("\n".join(samples) + "\nReceived: 403\n", encoding="utf-8")
            sanitize(report)
            data = report.read_text(encoding="utf-8")
            self.assertNotIn("example", data)
            self.assertNotIn(token, data)
            self.assertEqual(data.count("[redigido]"), len(samples))
            self.assertIn("Received: 403", data)
            self.assertEqual(redact(data), data)


if __name__ == "__main__":
    unittest.main()
