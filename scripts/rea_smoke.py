"""Vérifie une vraie session MCP sur une archive synthétique, sans modèle ni clé."""
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import tomllib
import zipfile

ROOT = Path(__file__).resolve().parents[1]
CONFIG = tomllib.loads((ROOT / ".codex/config.toml").read_text())["mcp_servers"]["baticraft_rea"]


def check():
    with tempfile.TemporaryDirectory() as work:
        bundle = Path(work) / "devis.zip"
        with zipfile.ZipFile(bundle, "w") as archive:
            archive.write(ROOT / "tests/fixtures/devis.json", "devis.json")
        cmd = [shutil.which(CONFIG["command"]) or CONFIG["command"], *CONFIG["args"]]
        proc = subprocess.Popen(cmd, cwd=work, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                text=True, encoding="utf-8")
        def rpc(num, method, params):
            body = dict(jsonrpc="2.0", method=method, params=params)
            if num is not None:
                body["id"] = num
            proc.stdin.write(json.dumps(body) + "\n")
            proc.stdin.flush()
            if num is None:
                return
            for line in proc.stdout:
                msg = json.loads(line)
                if msg.get("id") != num:
                    continue
                if "error" in msg:
                    raise RuntimeError(msg["error"])
                return msg["result"]
            raise RuntimeError("REA a fermé la session MCP prématurément")
        try:
            server = rpc(1, "initialize", {"protocolVersion": "2025-06-18", "capabilities": {},
                                          "clientInfo": {"name": "baticraft-check", "version": "1"}})
            print(server["serverInfo"], flush=True)
            rpc(None, "notifications/initialized", {})
            names, params = {}, {}
            for i in range(2, 52):
                page = rpc(i, "tools/list", params)
                names.update({tool["name"]: tool for tool in page["tools"]})
                if not page.get("nextCursor"):
                    break
                params = {"cursor": page["nextCursor"]}
            missing = set(CONFIG["enabled_tools"]) - names.keys()
            if missing:
                raise RuntimeError(f"Outils absents du serveur REA {missing}")
            print("Outils MCP disponibles", *CONFIG["enabled_tools"])
            schema = names["inspect_artifact"]["inputSchema"]
            props = schema.get("properties", {})
            field = next((f for f in ("path", "file_path", "artifact_path", "target") if f in props), None)
            if not field:
                raise RuntimeError(f"Schéma d’inspection inconnu {list(props)}")
            result = rpc(52, "tools/call", {"name": "inspect_artifact", "arguments": {field: str(bundle)}})
            if result.get("isError") or "devis.json" not in json.dumps(result):
                raise RuntimeError(f"Inspection de test incorrecte {str(result)[:800]}")
        finally:
            proc.stdin.close()
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                proc.terminate()
                proc.wait(timeout=5)


if __name__ == "__main__":
    check()
    print("REA • MCP et inspection locale OK")
