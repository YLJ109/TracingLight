import json
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

from services.maintenance import upload_snapshot

CLI = Path(__file__).resolve().parents[1] / "services/maintenance/migrate_assignment_attachments.py"
LEGACY = "1780000000000-ffffffffffffffff.txt"
EXISTING = "3-" + "b" * 32 + ".txt"


class AttachmentMigrationTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(prefix="tl-attachment-migration-")
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name).resolve()
        uploads = self.root / "uploads"
        private = self.root / "private"
        private.mkdir()
        (private / EXISTING).write_bytes(b"private")
        (uploads / "avatars").mkdir(parents=True)
        (uploads / "avatars/one.jpg").write_bytes(b"avatar")
        (uploads / LEGACY).write_bytes(b"sensitive-fixture")
        (uploads / "unclaimed.txt").write_bytes(b"orphan")
        self.snapshot = self.root / "snapshot"
        self.digest, _ = upload_snapshot.backup(uploads, private, self.snapshot)
        self.db = self.root / "database/tracinglight.db"
        self.db.parent.mkdir()
        self.review = self.root / "review.json"
        self.output = self.root / "candidate"
        self.answer = {
            "files": [{"path": "uploads/" + LEGACY, "name": "sensitive-fixture.txt", "size": 17},
                      {"path": "api/assignment-attachments/" + EXISTING, "size": 7}],
            "template": {"steps": "sensitive-fixture"},
        }
        with closing(sqlite3.connect(self.db)) as db:
            db.executescript("""
                CREATE TABLE user(id INTEGER PRIMARY KEY,role,is_active,class_id);
                CREATE TABLE course(id INTEGER PRIMARY KEY,class_id,teacher_id);
                CREATE TABLE course_member(course_id,student_id);
                CREATE TABLE course_roster_policy(course_id,manual);
                CREATE TABLE assignment(id INTEGER PRIMARY KEY,course_id,teacher_id,question_ids);
                CREATE TABLE question(id INTEGER PRIMARY KEY,course_id,question_type);
                CREATE TABLE answer(id INTEGER PRIMARY KEY,assignment_id,student_id REFERENCES user(id),
                                    question_id,student_answer,is_submitted);
                CREATE TABLE grading_task(assignment_id,student_id,question_id,student_answer,total_score);
                CREATE TABLE error_book(assignment_id,student_id,question_id,student_answer);
                CREATE TABLE grading_job(assignment_id,student_id,status);
                INSERT INTO user VALUES (3,'student',1,1),(4,'student',1,1);
                INSERT INTO course VALUES(1,1,2);
                INSERT INTO assignment VALUES(1,1,2,'[10]');
                INSERT INTO question VALUES(10,1,'attachment');
            """)
            db.execute("INSERT INTO answer VALUES(1,1,3,10,?,1)", (json.dumps(self.answer),))
            db.executescript("""
                INSERT INTO grading_task SELECT 1,3,10,student_answer,88 FROM answer;
                INSERT INTO error_book SELECT 1,3,10,student_answer FROM answer;
                INSERT INTO error_book VALUES(1,3,10,'earlier version');
            """)

    def sql(self, command, *params):
        with closing(sqlite3.connect(self.db)) as db, db:
            db.execute(command, params)

    def cli(self, *options, error=None):
        before = self.db.read_bytes()
        result = subprocess.run([sys.executable, "-B", CLI, "--database", self.db, "--snapshot",
                                 self.snapshot, "--sha256", self.digest, *options],
                                capture_output=True, cwd=self.root, timeout=15)
        self.assertEqual(before, self.db.read_bytes())
        for data in (LEGACY.encode(), b"sensitive-fixture", str(self.root).encode()):
            self.assertNotIn(data, result.stdout + result.stderr)
        if error:
            self.assertEqual(result.returncode, 1)
            self.assertIn(error.encode(), result.stderr)
            self.assertFalse(result.stdout)
        else:
            self.assertEqual(result.returncode, 0, result.stderr)
            return json.loads(result.stdout)

    def approve(self):
        self.cli("--review", self.review)
        info = json.loads(self.review.read_bytes())
        item = info["files"]["uploads/" + LEGACY]
        self.assertEqual(item["student_id"], 3)
        self.assertFalse(item["confirmed"])
        item["confirmed"] = True
        self.review.write_text(json.dumps(info), encoding="utf8")

    def apply(self, **kwargs):
        return self.cli("--approved", self.review, "--output", self.output, **kwargs)

    def test_isolated_candidate_and_unchanged_rollback_sources(self):
        before = set(self.root.iterdir())
        self.assertEqual(self.cli(), {"mode": "dry_run", "answers": 1, "files": 1, "unreferenced_root_files": 1})
        self.assertEqual(before, set(self.root.iterdir()))
        self.approve()
        self.assertEqual(self.apply()["mode"], "candidate")
        with closing(sqlite3.connect(self.output / "data/tracinglight.db")) as db:
            self.assertEqual(db.execute("PRAGMA integrity_check").fetchone()[0], "ok")
            self.assertFalse(db.execute("PRAGMA foreign_key_check").fetchall())
            raw, submitted = db.execute("SELECT student_answer,is_submitted FROM answer").fetchone()
            self.assertEqual(submitted, 1)
            self.assertEqual(db.execute("SELECT * FROM grading_task").fetchone(), (1, 3, 10, raw, 88))
            self.assertEqual(db.execute("SELECT student_answer FROM error_book ORDER BY rowid").fetchall(),
                             [(raw,), ("earlier version",)])
        migrated = json.loads(raw)
        path = migrated["files"][0]["path"]
        self.assertRegex(path, r"^api/assignment-attachments/3-[a-f0-9]{32}\.txt$")
        migrated["files"][0]["path"] = "uploads/" + LEGACY
        self.assertEqual(migrated, self.answer)
        self.assertEqual((self.output / "data" / path.removeprefix("api/")).read_bytes(), b"sensitive-fixture")
        self.assertEqual((self.output / "data/assignment-attachments" / EXISTING).read_bytes(), b"private")
        public = self.output / "public/uploads"
        self.assertEqual([p.name for p in public.iterdir()], ["avatars"])
        self.assertEqual((public / "avatars/one.jpg").read_bytes(), b"avatar")
        upload_snapshot.verify(self.snapshot, self.digest)
        with closing(sqlite3.connect(self.db)) as db:
            self.assertEqual(json.loads(db.execute("SELECT student_answer FROM answer").fetchone()[0]), self.answer)

    def test_conflicting_draft_cannot_claim_another_students_file(self):
        self.sql("INSERT INTO answer VALUES(2,1,4,10,?,0)", json.dumps({"files": self.answer["files"][:1]}))
        self.cli("--review", self.review, error="conflicting_students")
        self.assertFalse(self.review.exists())

    def test_unverified_and_changed_inputs_are_blocked(self):
        self.cli("--review", self.review)
        self.apply(error="missing_confirmation")
        self.review.unlink()
        self.approve()
        self.sql("UPDATE answer SET is_submitted=0")
        self.apply(error="snapshot_changed")
        (self.snapshot / "uploads" / LEGACY).write_bytes(b"altered")
        self.apply(error="Migration rejected")
        self.assertFalse(self.output.exists())

    def test_unsafe_paths_mismatched_sizes_and_private_owners(self):
        for path, error in [
            ("uploads/../secret.txt", "invalid_legacy_path"),
            ("uploads/1780000000000-aaaaaaaaaaaaaaaa.txt", "missing_legacy_file"),
            ("api/assignment-attachments/4-"+"c"*32+".txt", "private_owner_conflict"),
            ("uploads/" + LEGACY, "file_size_mismatch"),
        ]:
            self.sql("UPDATE answer SET student_answer=?", json.dumps({"files": [{"path": path, "size": 1}]}))
            self.cli(error=error)

    def test_grading_in_progress_and_manual_roster_are_respected(self):
        self.sql("INSERT INTO grading_job VALUES(1,3,'running')")
        self.cli(error="grading_in_progress")
        self.sql("UPDATE grading_job SET status='completed'")
        self.sql("INSERT INTO course_roster_policy VALUES(1,1)")
        self.cli(error="scope_mismatch")
        self.sql("INSERT INTO course_member VALUES(1,3)")
        self.assertEqual(self.cli()["answers"], 1)

    def test_existing_destinations_and_public_output_are_never_used(self):
        self.approve()
        before = self.review.read_bytes()
        self.cli("--review", self.review, error="Migration rejected")
        self.assertEqual(before, self.review.read_bytes())
        self.output.mkdir()
        self.apply(error="Migration rejected")
        self.assertTrue(self.output.is_dir())
        self.output = self.root / "public"
        self.apply(error="Migration rejected")
        self.assertFalse(self.output.exists())

    def test_failed_transaction_removes_only_new_candidate(self):
        self.sql("CREATE TRIGGER blocked BEFORE UPDATE ON answer BEGIN SELECT RAISE(ABORT,'sensitive-fixture'); END")
        self.approve()
        self.apply(error="Migration rejected")
        self.assertFalse(self.output.exists())
        self.assertTrue(self.review.is_file())
        upload_snapshot.verify(self.snapshot, self.digest)


if __name__ == "__main__":
    unittest.main()
