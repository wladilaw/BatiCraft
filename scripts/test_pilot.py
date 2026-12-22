"""Tests hors réseau du catalogue et du pilote avec un double du client Codex."""
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import pilot


class PilotTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve() / "repo"
        self.root.mkdir()
        (self.root / "docs").mkdir()
        (self.root / "src").mkdir()
        self.file = self.root / pilot.TABLE
        self.header = "id,module,fonction,statut,scenario,source\n"
        self.row = "TST-001,Test,Exemple,a_faire,Vérifier,https://example.org\n"
        self.file.write_text(self.header + self.row, encoding="utf-8")

    def test_duplicates(self):
        self.file.write_text(self.header + self.row * 2, encoding="utf-8")
        with self.assertRaises(ValueError):
            pilot.read_catalog(self.root)

    def test_evidence(self):
        self.file.write_text(self.header + self.row.replace("a_faire", "verifie"), encoding="utf-8")
        with self.assertRaises(ValueError):
            pilot.read_catalog(self.root)

    def test_agent_contracts(self):
        self.assertIn("bc_qa", pilot.roles())
        self.assertIn("workspace-write", pilot.codex_command())
        self.assertIn("baticraft_rea", pilot.prompt([]))

    def test_isolated_branch(self):
        real_run = pilot.run
        run = lambda *a: real_run("git", *a, cwd=self.root, capture=True)
        run("init", "-q", "-b", "main")
        run("add", "docs")
        run("-c", "user.name=Test", "-c", "user.email=test@example.org", "commit", "-qm", "start")
        cases = pilot.read_catalog(self.root)

        def runner(*cmd, cwd=None, **kw):
            if cmd[0] != "codex":
                return real_run(*cmd, cwd=cwd or self.root, **kw)
            self.assertNotEqual(cwd, self.root)
            self.assertIn("TST-001", kw["input"])
            (cwd / "src").mkdir()
            (cwd / "src/lib.rs").write_text("// test\n", encoding="utf-8")
            (cwd / pilot.TABLE).write_text(self.header + self.row.replace("a_faire", "prototype"),
                                            encoding="utf-8")

        with patch.object(pilot, "ROOT", self.root), patch.object(pilot, "run", runner), \
                patch.object(pilot, "roles", return_value={}), \
                patch.object(pilot, "codex_command", return_value=["codex"]), \
                patch.object(pilot, "verify") as verify:
            pilot.batch(cases, list(cases.values()))
            verify.assert_called_once()
            self.assertEqual(pilot.read_catalog(self.root), cases)
            self.assertEqual(run("branch", "--show-current").strip(), "main")
            with self.assertRaises(ValueError):
                pilot.batch(cases, list(cases.values()))
