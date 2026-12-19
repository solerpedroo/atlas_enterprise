"""Check the Atlas contract and report documented statuses without promoting gates."""

import argparse
import re
import subprocess
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONTROL = re.compile(r"G\d+|S\d\d|(?:E2E|PERF)-.+")
IDENTIFIER = re.compile(r"\b(?:[A-Z][A-Z0-9]*-\d\d|E2E-[ABC]|G\d{1,2}|S\d\d)\b")
STATES = {"NOT_STARTED", "NOT_RUN", "IN_PROGRESS", "PASS", "FAIL", "BLOCKED", "PARTIAL"}


def check(
    contract: str, matrix: str, docs: Path, history: bool = False
) -> tuple[dict[str, tuple[int, str]], list[str]]:
    expected = set(IDENTIFIER.findall(contract))
    results: dict[str, tuple[int, str]] = {}
    errors: list[str] = []
    for index, line in enumerate(matrix.splitlines(), 1):
        if not line.startswith("| ") or line.startswith("| ID |"):
            continue
        cells = [s.strip() for s in re.split(r"(?<!\\)\|", line.strip("|"))]
        if len(cells) != 9:
            errors.append(f"Linha {index} com {len(cells)} colunas, esperadas 9")
            continue
        key, wave, component, test, command, status, evidence, revision, _ = cells
        if re.fullmatch("G[0-9]+", key) and key[1:] != wave:
            errors.append(f"Gate {key} em onda incorreta")
        if key in results:
            errors.append(f"ID repetido {key}")
        if not re.fullmatch("10|[0-9]", wave) or status not in STATES:
            errors.append(f"Onda ou resultado inválido em {key}")
            continue
        results[key] = int(wave), status
        for link in re.findall(r"\]\(([^)]+)\)", line):
            if link.startswith(("https://", "http://", "#")):
                continue
            path = (docs / link.split("#")[0]).resolve()
            if not path.is_relative_to(docs.parent.resolve()) or not path.is_file():
                errors.append(f"Arquivo ausente ou externo em {key} · {link}")
        if status != "PASS":
            continue
        if any(value in {"", "—", "-"} for value in (test, command, component)):
            errors.append(f"PASS sem componente, teste ou comando em {key}")
        links = re.findall(r"\]\((evidence/[^)#]+)", evidence)
        if not any(
            (docs / link).is_file()
            and (docs / link).stat().st_size
            and (docs / link).resolve().is_relative_to((docs / "evidence").resolve())
            for link in links
        ):
            errors.append(f"PASS sem evidência local em {key}")
        if not re.fullmatch("[a-f0-9]{7,40}", revision) or (
            history
            and subprocess.run(
                ["git", "cat-file", "-e", revision + "^{commit}"],
                cwd=docs.parent,
                stderr=subprocess.DEVNULL,
                check=False,
            ).returncode
        ):
            errors.append(f"Revisão inválida em {key} · {revision}")
    for gate, (wave, status) in results.items():
        if re.fullmatch(r"G\d+", gate) and wave and status == "PASS":
            previous = results.get(f"G{wave - 1}")
            if not previous or previous[1] != "PASS":
                errors.append(f"Gate {gate} sem aprovação do anterior")
    for key in sorted(expected - results.keys()):
        errors.append(f"Falta o ID {key}")
    for key in sorted(results.keys() - expected):
        errors.append(f"ID fora do contrato {key}")
    return results, errors


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--history",
        action="store_true",
        help="Confere commits em um clone com histórico completo",
    )
    args = parser.parse_args()
    results, errors = check(
        (ROOT / "Atlas_Enterprise_Implementation_Plan.md").read_text(),
        (ROOT / "docs/TRACEABILITY.md").read_text(),
        ROOT / "docs",
        args.history,
    )
    for wave in range(11):
        if f"G{wave}" not in results:
            errors.append(f"Gate obrigatório ausente G{wave}")
    if errors:
        print("\n".join(errors), file=sys.stderr)
        return 1
    print(f"{len(results)} IDs. Contagens documentadas, sem estimativa de esforço.")
    for wave in range(11):
        rows = {
            key: state
            for key, (n, state) in results.items()
            if n == wave and not CONTROL.fullmatch(key)
        }
        pending = " ".join(key for key, state in rows.items() if state != "PASS")
        gate = f"G{wave}"
        count = (
            f"{list(rows.values()).count('PASS')}/{len(rows)}"
            if rows
            else "sem IDs funcionais"
        )
        print(
            f"Onda {wave:2} · {count} · {gate} {results[gate][1]} · {pending}".rstrip(
                " ·"
            )
        )
    for title, pattern in (
        ("Requisitos", None),
        ("Gates", r"G\d+"),
        ("E2E", "E2E-.+"),
        ("Metas", "PERF-.+"),
        ("Cenários", "S.."),
    ):
        stats = Counter(
            state
            for key, (_, state) in results.items()
            if (re.fullmatch(pattern, key) if pattern else not CONTROL.fullmatch(key))
        )
        print(
            f"{title} · {stats.total()} · "
            + ", ".join(f"{k} {v}" for k, v in sorted(stats.items()))
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
