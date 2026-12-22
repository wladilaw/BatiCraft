"""Rejoue des devis fictifs versionnés. Les entrées reprennent les quatre colonnes de quote."""

import argparse
import json
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
FIELDS = ("HT", "TVA", "TTC")


def unsigned(value):
    return type(value) is int and 0 <= value < 2**64


def valid_text(value):
    return isinstance(value, str) and value.isprintable() and value.strip()


def load_cases(path):
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or set(data) != {"reference", "version", "cases"}:
        raise ValueError("Champs attendus : reference, version, cases")
    if not all(valid_text(data[k]) for k in ("reference", "version")):
        raise ValueError("Référence et version textuelles obligatoires")
    if not isinstance(data["cases"], list) or not data["cases"]:
        raise ValueError("Aucun scénario à comparer")
    seen = set()
    for i, case in enumerate(data["cases"], 1):
        if not isinstance(case, dict) or not valid_text(case.get("id")) or case["id"] in seen:
            raise ValueError(f"Cas {i} : identifiant absent, invalide ou dupliqué")
        name = case["id"]
        seen.add(name)
        rows = case.get("lines")
        if not isinstance(rows, list) or not all(
            isinstance(row, list) and len(row) == 4 and all(map(unsigned, row)) for row in rows
        ):
            raise ValueError(f"{name} : quatre entiers non signés de 64 bits par ligne requis")
        if set(case) == {"id", "lines", "error"} and valid_text(case["error"]):
            continue
        totals = case.get("expected")
        if (set(case) != {"id", "lines", "expected"} or not isinstance(totals, dict)
                or set(totals) != set(FIELDS) or not all(map(unsigned, totals.values()))):
            raise ValueError(f"{name} : fournir les trois montants en centimes ou une erreur")
    return data


def build_cli():
    result = subprocess.run(
        ["cargo", "build", "--locked", "--offline", "--bin", "baticraft", "--message-format=json-render-diagnostics"],
        cwd=ROOT, check=True, stdout=subprocess.PIPE, encoding="utf-8",
    )
    for line in result.stdout.splitlines():
        event = json.loads(line)
        if event.get("executable") and event["target"]["name"] == "baticraft":
            return event["executable"]
    raise ValueError("Cargo n’a signalé aucun exécutable baticraft")


def compare(executable, case):
    raw = "".join(";".join(map(str, row)) + "\n" for row in case["lines"])
    run = subprocess.run([executable, "quote"], input=raw, capture_output=True,
                         encoding="utf-8", timeout=10)
    if "error" in case:
        if run.returncode != 2 or run.stdout or case["error"] not in run.stderr:
            yield f"rejet attendu ({case['error']}), code {run.returncode}, {run.stdout}{run.stderr}"
        return
    match = re.fullmatch(r"HT=([0-9]+) TVA=([0-9]+) TTC=([0-9]+)\n", run.stdout)
    if run.returncode or run.stderr or not match:
        yield f"sortie inattendue (code {run.returncode}) : {run.stdout}{run.stderr}"
        return
    for field, actual in zip(FIELDS, map(int, match.groups())):
        expected = case["expected"][field]
        if expected != actual:
            yield f"{field} attendu {expected}, obtenu {actual}, écart {actual - expected:+d} centime(s)"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("fixture", type=Path, nargs="?", default=ROOT / "tests/fixtures/devis.json")
    data = load_cases(parser.parse_args().fixture)
    print(f"Référence {data['reference']} · version {data['version']}")
    executable = build_cli()
    passed = 0
    for case in data["cases"]:
        errors = list(compare(executable, case))
        if not errors:
            passed += 1
        print(case["id"], " | ".join(errors) if errors else "OK")
    total = len(data["cases"])
    print(f"{passed}/{total} scénarios conformes à cette référence")
    return int(passed != total)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        print(f"Comparaison interrompue : {error}", file=sys.stderr)
        sys.exit(2)
