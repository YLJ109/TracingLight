import json
import os
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

CLI = Path(__file__).resolve().parents[1] / "services/maintenance/backup.py"


class BackupDestinationTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(prefix="tl-backup-test-")
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name).resolve()
        self.database = self.root / "source.db"
        with closing(sqlite3.connect(self.database)) as db:
            db.executescript("CREATE TABLE sample(value TEXT); INSERT INTO sample VALUES('synthetic');")

    def backup(self, directory):
        before = self.database.read_bytes()
        result = subprocess.run([sys.executable, "-B", CLI, "--source", self.database],
                                env={**os.environ, "TRACINGLIGHT_BACKUP_DIR": str(directory)},
                                cwd=self.root, capture_output=True, timeout=20)
        self.assertEqual(self.database.read_bytes(), before)
        return result

    def test_public_directory_is_refused_before_any_write(self):
        destination = self.root / "PUBLIC" / "uploads" / "backups"
        result = self.backup(destination)
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse((self.root / "PUBLIC").exists())

    def test_directory_link_cannot_redirect_a_backup(self):
        exposed = self.root / "public"
        exposed.mkdir()
        alias = self.root / "alias"
        if os.name == "nt":
            subprocess.run(["powershell.exe", "-NoProfile", "-Command",
                            "New-Item -ItemType Junction -Path $env:LINK_PATH -Target $env:LINK_TARGET "
                            "-ErrorAction Stop | Out-Null"], check=True,
                           env={**os.environ, "LINK_PATH": str(alias), "LINK_TARGET": str(exposed)})
        else:
            alias.symlink_to(exposed, target_is_directory=True)
        self.assertNotEqual(self.backup(alias / "backups").returncode, 0)
        self.assertFalse(list(exposed.iterdir()))

    def test_private_path_creates_distinct_verified_copies(self):
        directory = self.root / "data" / "backups"
        reports = []
        for _ in range(2):
            result = self.backup(directory)
            self.assertEqual(result.returncode, 0, result.stderr)
            report = json.loads(result.stdout)
            self.assertEqual(report["integrity"], ["ok"])
            self.assertEqual(report["foreign_key_violations"], 0)
            backup = Path(report["backup"])
            self.assertTrue(backup.is_file() and backup.parent.parent == directory)
            reports.append(backup)
        self.assertNotEqual(*reports)
