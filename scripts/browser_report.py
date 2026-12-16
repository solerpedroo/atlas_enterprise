"""Filter Playwright diagnostics before exposing them to CI or local reports."""

import os
from pathlib import Path
import re
import subprocess
import sys

JWT = re.compile(r"eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+")
SENSITIVE = re.compile(
    r"""(?i)\b(authorization|proxy-authorization|cookie|set-cookie|access_token|refresh_token|id_token|client_secret)\b["']?\s*[:=]\s*[^\r\n]+"""
)
BEARER = re.compile(r"(?i)\bbearer\s+[A-Za-z0-9._~+/-]+=*")


def redact(line: str) -> str:
    line = SENSITIVE.sub(r"\1: [redigido]", line)
    line = BEARER.sub("[redigido]", line)
    line = JWT.sub("[redigido]", line)
    password = os.environ.get("DEMO_PASSWORD")
    return line.replace(password, "[redigido]") if password else line


def sanitize(path: Path) -> None:
    if path.is_symlink() or not path.is_file():
        return
    data = path.read_text(encoding="utf-8", errors="replace")
    safe = redact(data)
    if data != safe:
        path.write_text(safe, encoding="utf-8")


def run() -> int:
    os.umask(0o077)
    try:
        with subprocess.Popen(
            ["./node_modules/.bin/playwright", "test", *sys.argv[1:]],
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
        ) as process:
            assert process.stdout is not None
            for line in process.stdout:
                print(redact(line), end="", flush=True)
            return process.wait()
    finally:
        for report in Path("test-results").rglob("error-context.md"):
            sanitize(report)


if __name__ == "__main__":
    sys.exit(run())
