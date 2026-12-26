"""Compare the individual normative IDs to the release register, without running a stack."""

import argparse
from collections import Counter
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[2]
DEFINITION = re.compile(r"^(?:- |\| |Requisito )?([A-Z0-9]+-S?\d{2})(?:\s*\||:)", re.M)
GATE = re.compile(r"^\*\*Gate (G3D-\d{2}):", re.M)
STATES = {"NOT_STARTED", "IN_PROGRESS", "NOT_RUN", "BLOCKED", "PASS", "FAIL"}


def committed_evidence(name: str) -> bool:
    path = ROOT / name
    if (
        not path.is_file()
        or path.stat().st_size == 0
        or path.resolve() != path
        or not path.is_relative_to(ROOT / "docs/evidence")
    ):
        return False
    for command in (
        ["git", "cat-file", "-e", f"HEAD:{name}"],
        ["git", "diff", "--quiet", "HEAD", "--", name],
    ):
        if subprocess.run(
            command, cwd=ROOT, timeout=5, check=False, stderr=subprocess.DEVNULL
        ).returncode:
            return False
    return True


def validate(plan: str, matrix: str) -> tuple[dict[str, str], list[str]]:
    expected = set(DEFINITION.findall(plan) + GATE.findall(plan))
    if len(GATE.findall(plan)) != 19 or len(expected) < 167:
        raise ValueError("Rever extração dos requisitos do contrato")
    states: dict[str, str] = {}
    errors = []
    for line in matrix.splitlines():
        if not line.startswith("| "):
            continue
        cells = [cell.strip() for cell in re.split(r"(?<!\\)\|", line)[1:-1]]
        if not cells or cells[0] in {"ID", "Gate"}:
            continue
        key, state = cells[0], cells[-1]
        if key not in expected or key in states or state not in STATES:
            errors.append(f"Linha inválida ou duplicada {key} ({state})")
        states[key] = state
        if state != "PASS":
            continue
        if any(not cell for cell in cells) or len(cells) < 6:
            errors.append(f"{key} sem campos obrigatórios")
        if not re.search(r"(?:^|[ ·])exit 0(?:[ ·]|$)", cells[-2]):
            errors.append(f"{key} sem registro de saída zero")
        match = re.search(r"`([a-f0-9]{7,40})`", line)
        files = re.findall(r"`(docs/evidence/[\w./-]+\.[\w]+)`", line)
        if not match or not any(committed_evidence(name) for name in files):
            errors.append(f"{key} sem SHA ou arquivo de evidência")
        elif subprocess.run(
            ["git", "merge-base", "--is-ancestor", match.group(1), "HEAD"],
            cwd=ROOT,
            timeout=5,
            check=False,
        ).returncode:
            errors.append(f"{key} sem commit local correspondente")
    errors.extend(f"Ausente {key}" for key in sorted(expected - states.keys()))
    return states, errors


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--release", action="store_true")
    args = parser.parse_args()
    states, errors = validate(
        (
            ROOT / "Atlas_Digital_Twin_Engine_Advanced_3D_Implementation_Plan.md"
        ).read_text(),
        (ROOT / "docs/3d/TRACEABILITY.md").read_text(),
    )
    print(len(states), "IDs", dict(Counter(states.values())))
    if errors:
        print("\n".join(errors))
        raise SystemExit(1)
    if args.release and set(states.values()) != {"PASS"}:
        print("Aceite 3D pendente. Consulte docs/3d/TRACEABILITY.md")
        raise SystemExit(2)
