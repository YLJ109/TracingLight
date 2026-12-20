import hashlib
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

CLI = Path(__file__).resolve().parents[1] / "services/maintenance/upload_snapshot.py"


class UploadSnapshotTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(prefix="tl-upload-test-")
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name).resolve()
        self.uploads = self.root / "public/uploads"
        self.private = self.root / "custom-private"
        self.snapshot = self.root / "snapshot"
        self.restored = self.root / "restored"
        self.samples = {
            "avatars/avatar.png": b"avatar",
            "materials/课程资料.txt": b"x" * (1024 * 1024 + 5),
            "legacy.pdf": b"",
        }
        for name, data in self.samples.items():
            path = self.uploads / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
        (self.uploads / "empty").mkdir()
        self.private.mkdir()
        (self.private / "sample.pdf").write_bytes(b"private")

    def cli(self, *args, failure=False):
        result = subprocess.run([sys.executable, "-B", CLI, *args], cwd=self.root, capture_output=True,
                                env={**os.environ, "ASSIGNMENT_ATTACHMENT_DIR": str(self.private)})
        if failure:
            self.assertEqual(result.returncode, 1, result.stderr)
            self.assertFalse(result.stdout)
            return
        self.assertEqual(result.returncode, 0, result.stderr)
        return json.loads(result.stdout)

    def backup(self, target=None, failure=False):
        return self.cli("backup", "--uploads", self.uploads, "--output", target or self.snapshot, failure=failure)

    def restore(self, digest, target=None, failure=False):
        return self.cli("restore", "--snapshot", self.snapshot, "--sha256", digest,
                        "--output", target or self.restored, failure=failure)

    def test_round_trip_preserves_public_private_and_empty_files(self):
        report = self.backup()
        digest = report["manifest_sha256"]
        self.assertEqual(digest, hashlib.sha256((self.snapshot / "manifest.json").read_bytes()).hexdigest())
        self.assertEqual(report["files"], 4)
        self.assertEqual(report["bytes"], sum(map(len, self.samples.values())) + len(b"private"))
        self.assertEqual(self.cli("verify", "--snapshot", self.snapshot, "--sha256", digest), report)
        self.assertEqual(self.restore(digest), report)
        for name, data in self.samples.items():
            self.assertEqual((self.uploads / name).read_bytes(), data)
            self.assertEqual((self.restored / "public/uploads" / name).read_bytes(), data)
        self.assertTrue((self.restored / "public/uploads/empty").is_dir())
        self.assertFalse(list((self.restored / "public").rglob("sample.pdf")))
        self.assertEqual((self.restored / "data/assignment-attachments/sample.pdf").read_bytes(), b"private")
        self.assertEqual(self.backup(self.root / "second"), report)

    def test_missing_extra_changed_and_untrusted_manifest_are_rejected_before_restore(self):
        digest = self.backup()["manifest_sha256"]
        sample = self.snapshot / "assignment-attachments/sample.pdf"
        sample.unlink()
        self.restore(digest, failure=True)
        sample.write_bytes(b"changed")
        self.restore(digest, failure=True)
        sample.write_bytes(b"private")
        extra = self.snapshot / "uploads/extra"
        extra.touch()
        self.restore(digest, failure=True)
        extra.unlink()
        self.restore("0" * 64, failure=True)
        listing = self.snapshot / "manifest.json"
        listing.write_bytes(b'{"entries":[{"file":"../../outside"}]}')
        self.restore(digest, failure=True)
        self.restore(hashlib.sha256(listing.read_bytes()).hexdigest(), failure=True)
        self.assertFalse(self.restored.exists())
        self.assertFalse((self.root / "outside").exists())

    def test_existing_nested_and_public_output_are_refused(self):
        digest = self.backup()["manifest_sha256"]
        for target in (self.uploads, self.snapshot, self.root / "public/new", self.private / "nested"):
            self.backup(target, failure=True)
        self.restore(digest, self.snapshot / "nested", failure=True)
        self.restore(digest, self.root / "public/new", failure=True)
        self.restored.mkdir()
        self.restore(digest, failure=True)
        self.assertEqual(list(self.restored.iterdir()), [])
        self.assertFalse((self.root / "public/new").exists())
        self.assertFalse((self.private / "nested").exists())
        self.assertEqual(self.backup(self.root / "second")["manifest_sha256"], digest)

    def test_hard_links_and_missing_source_never_produce_a_snapshot(self):
        self.cli("backup", "--uploads", self.uploads, "--attachments", self.root / "missing",
                 "--output", self.snapshot, failure=True)
        self.cli("backup", "--uploads", self.uploads, "--attachments", self.uploads / "empty",
                 "--output", self.snapshot, failure=True)
        os.link(self.private / "sample.pdf", self.uploads / "link")
        self.backup(failure=True)
        self.assertFalse(self.snapshot.exists())
        self.assertEqual((self.private / "sample.pdf").read_bytes(), b"private")

    def test_directory_link_is_refused_in_source_snapshot_and_output_ancestor(self):
        digest = self.backup()["manifest_sha256"]
        alias = self.uploads / "alias"
        if os.name == "nt":
            subprocess.run(["powershell.exe", "-NoProfile", "-Command",
                            "New-Item -ItemType Junction -Path $env:LINK_PATH -Target $env:LINK_TARGET "
                            "-ErrorAction Stop | Out-Null"], check=True,
                           env={**os.environ, "LINK_PATH": str(alias), "LINK_TARGET": str(self.private)})
        else:
            alias.symlink_to(self.private, target_is_directory=True)
        self.backup(self.root / "second", failure=True)
        self.assertFalse((self.root / "second").exists())
        alias = alias.rename(self.root / "outside-public")
        self.restore(digest, alias / "new", failure=True)
        self.assertFalse((self.private / "new").exists())
        alias.rename(self.snapshot / "uploads/alias")
        self.restore(digest, failure=True)
        self.assertFalse(self.restored.exists())
        self.assertEqual((self.private / "sample.pdf").read_bytes(), b"private")
