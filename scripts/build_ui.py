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
    # Les diagnostics embarqués par Rust peuvent révéler le chemin du profil local.
    # Les mêmes préfixes s’appliquent à la bibliothèque et au pont.
    sysroot = subprocess.check_output(
        ["rustc", "--print", "sysroot"], cwd=ROOT, text=True,
    ).strip()
    remap = [
        f"--remap-path-prefix={sysroot}=/rust",
        f"--remap-path-prefix={ROOT}=/baticraft",
    ]
    subprocess.run(
        [
            "cargo", "rustc", "--lib", "--release", "--locked", "--offline",
            "--target", PLATFORM, "--target-dir", TARGET, "--", *remap,
        ],
        cwd=ROOT, check=True,
    )
    subprocess.run(
        [
            "rustc", "--edition=2021", "--target", PLATFORM, "--crate-type=cdylib",
            "--extern", f"baticraft={release / 'libbaticraft.rlib'}",
            "-L", f"dependency={release / 'deps'}", "-C", "opt-level=s",
            "-C", "panic=abort", "-C", "strip=symbols", "-D", "warnings",
            *remap, UI / "bridge.rs", "-o", WASM,
        ],
        cwd=ROOT, check=True,
    )
    compiled = WASM.read_bytes()
    if any(path.encode() in compiled for path in (str(ROOT), sysroot)):
        raise SystemExit("Chemin de compilation local détecté dans le module.")
    print(f"{WASM.name} — {WASM.stat().st_size:,} octets")


def assemble():
    template = (UI / "index.html").read_text(encoding="utf-8")
    fields = {
        "{{STYLE}}": "\n".join(
            (UI / name).read_text(encoding="utf-8")
            for name in ("style.css", "sales.css", "invoice-batch.css", "invoice-print.css", "letterhead.css", "france.css",
                         "hub.css", "sites.css", "planning.css",
                         "supply-ui.css", "purchases.css", "stock.css", "catalog-ui.css",
                         "assemblies.css", "tender.css", "contacts.css", "journals.css",
                         "metre.css", "einvoice.css", "service.css", "workspaces.css", "sections.css",
                         "fulfilment.css", "progress.css", "adjust.css", "reports.css", "field.css",
                         "reconcile.css", "cabinet.css", "general.css",
                         "statements.css", "matching.css", "fec.css", "closing.css", "assets.css", "vat-control.css", "cutoff.css",
                         "variants.css", "advances.css", "versions.css", "quotes.css", "texts.css", "follow-up.css", "revision.css", "reuse.css",
                         "choices.css", "collection.css", "situation-lines.css",
                         "addenda.css", "statement-market.css", "markets.css", "quote-pricing.css")
        ),
        "{{SCRIPT}}": "\n".join(
            (UI / name).read_text(encoding="utf-8")
            for name in ("acceptance.js", "consumer.js", "france.js", "ledger.js", "balance-allowance.js", "amount-target.js", "letterhead.js", "invoice-print.js", "invoice-batch.js", "sales.js",
                         "supply.js", "supply-ui.js", "hub.js", "sites.js", "planning.js",
                         "purchases.js", "stock.js", "catalog-ui.js",
                         "assemblies.js", "tender.js", "contacts.js", "journals.js",
                         "metre.js", "einvoice.js", "service.js", "workspaces.js", "sections.js",
                         "fulfilment.js", "progress.js", "adjust.js", "paperwork.js", "reports.js", "field.js",
                         "postings.js", "aged.js", "reconcile.js", "practice.js", "cab-pack.js",
                         "cabinet.js", "general.js", "matching.js", "statements.js",
                         "fec.js", "general-ui.js", "assets.js", "vat-control.js", "carry.js",
                         "cutoff.js", "closing.js", "closing-ui.js", "variants.js", "advances.js", "versions.js", "quotes.js", "texts.js",
                         "follow-up.js", "revision.js", "reuse.js", "choices.js", "collection.js",
                         "addenda.js", "situation-lines.js", "statement-market.js", "markets.js", "quote-pricing.js", "app.js")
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
