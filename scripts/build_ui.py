"""Compile le moteur Rust et fabrique une page HTML autonome, sans serveur."""

import argparse
import base64
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
UI = ROOT / "ui"
TARGET = ROOT / "target"
PLATFORM = "wasm32-unknown-unknown"
WASM = TARGET / "bridge.wasm"
HTML = TARGET / "BatiCraft.html"


def compile_bridge():
    release = TARGET / PLATFORM / "release"
    subprocess.run(
        [
            "cargo", "build", "--lib", "--release", "--locked", "--offline",
            "--target", PLATFORM, "--target-dir", TARGET,
        ],
        cwd=ROOT, check=True,
    )
    subprocess.run(
        [
            "rustc", "--edition=2021", "--target", PLATFORM, "--crate-type=cdylib",
            "--extern", f"baticraft={release / 'libbaticraft.rlib'}",
            "-L", f"dependency={release / 'deps'}", "-C", "opt-level=s",
            "-C", "panic=abort", "-C", "strip=symbols", "-D", "warnings",
            UI / "bridge.rs", "-o", WASM,
        ],
        cwd=ROOT, check=True,
    )
    print(f"{WASM.name} — {WASM.stat().st_size:,} octets")


def assemble():
    template = (UI / "index.html").read_text(encoding="utf-8")
    fields = {
        "{{STYLE}}": "\n".join(
            (UI / name).read_text(encoding="utf-8")
            for name in ("style.css", "sales.css", "invoice-print.css", "france.css",
                         "hub.css", "sites.css", "planning.css")
        ),
        "{{SCRIPT}}": "\n".join(
            (UI / name).read_text(encoding="utf-8")
            for name in ("acceptance.js", "consumer.js", "france.js", "ledger.js", "invoice-print.js", "sales.js",
                         "hub.js", "sites.js", "planning.js", "app.js")
        ),
        "{{WASM}}": base64.b64encode(WASM.read_bytes()).decode("ascii"),
    }
    for key in fields:
        if template.count(key) != 1:
            raise SystemExit(f"Le modèle HTML doit contenir exactement une fois {key}.")
    pattern = "|".join(map(re.escape, fields))
    result = re.sub(pattern, lambda match: fields[match[0]], template)
    HTML.write_bytes(result.encode("utf-8"))
    print(f"{HTML} — {HTML.stat().st_size:,} octets")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--wasm-only", action="store_true", help="Compiler uniquement le module WASM")
    args = parser.parse_args()
    compile_bridge()
    if not args.wasm_only:
        assemble()
