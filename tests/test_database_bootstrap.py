"""Exercise the real seed command only against temporary databases."""
import os
import time
import json
from contextlib import closing
import sqlite3
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class BootstrapTests(unittest.TestCase):
    def seed(self, database, *args):
        return subprocess.run(
            ["node", str(ROOT / "node_modules/tsx/dist/cli.mjs"),
             "src/storage/database/seed.ts", *args], cwd=ROOT,
            env={**os.environ, "DATABASE_PATH": str(database)},
            capture_output=True, timeout=90,
        )

    def test_existing_database_is_never_overwritten(self):
        with tempfile.TemporaryDirectory() as folder:
            database = Path(folder) / "existing.db"
            marker = b"must not be overwritten"
            database.write_bytes(marker)
            result = self.seed(database)
            self.assertNotEqual(result.returncode, 0)
            self.assertEqual(database.read_bytes(), marker)

    def test_replay_uses_same_questions_and_protects_existing_files(self):
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder)/'activity.db'
            target.write_bytes(b'keep')
            draws = []
            for name in ('alpha.db','beta.db'):
                output = Path(folder)/name
                result = self.seed(target, '--output', str(output), '--seed', 'class-2026')
                self.assertEqual(result.returncode, 0, result.stderr.decode('utf-8', errors='replace'))
                with closing(sqlite3.connect(output)) as db:
                    draws.append(db.execute('SELECT question_ids,question_scores FROM exam ORDER BY id').fetchall())
                original = output.read_bytes()
                self.assertNotEqual(self.seed(output).returncode, 0)
                self.assertEqual(self.seed(output, '--if-missing').returncode, 0)
                self.assertEqual(original, output.read_bytes())
            self.assertEqual(target.read_bytes(), b'keep')
            self.assertEqual(draws[0], draws[1])

    def test_random_papers_are_current_and_consistent(self):
        def inspect(file):
            result = self.seed(file)
            self.assertEqual(result.returncode, 0, result.stderr.decode("utf-8", errors="replace"))
            with closing(sqlite3.connect(file)) as db:
                bank = {key: (course, kind, kp) for key, course, kind, kp in
                        db.execute("SELECT id, course_id, question_type, knowledge_point_id FROM question")}
                self.assertGreaterEqual(len(bank), 640)
                self.assertEqual(len(bank), db.execute("SELECT count(*) FROM (SELECT DISTINCT course_id, content FROM question)").fetchone()[0])
                for cid in range(1, 5):
                    self.assertEqual(db.execute('SELECT count(*) FROM assignment WHERE course_id=?', (cid,)).fetchone()[0], 6)
                    self.assertEqual(db.execute('SELECT count(*) FROM exam WHERE course_id=?', (cid,)).fetchone()[0], 2)
                exams, tasks = [], []
                for table, start, end, dest in [('exam','start_at','end_at',exams), ('assignment','start_time','end_time',tasks)]:
                    rows = db.execute(f"""SELECT p.course_id,p.question_ids,p.question_scores,p.total_score,
                        unixepoch(p.{start}), unixepoch(p.{end}), p.teacher_id=c.teacher_id
                        FROM {table} p JOIN course c ON c.id=p.course_id ORDER BY p.id""").fetchall()
                    for cid, ids, scores, total, opened, deadline, owned in rows:
                        ids, scores = json.loads(ids), json.loads(scores)
                        self.assertTrue(owned)
                        self.assertGreater(deadline, opened)
                        self.assertGreater(deadline, time.time())
                        self.assertLess(deadline, time.time() + 18*86400)
                        self.assertEqual(len(ids), len(set(ids)))
                        self.assertEqual(set(scores), set(map(str, ids)))
                        self.assertTrue(all(v > 0 for v in scores.values()))
                        self.assertEqual(sum(scores.values()), 100)
                        self.assertEqual(total, 100)
                        self.assertEqual({bank[q][0] for q in ids}, {cid})
                        self.assertEqual({bank[q][1] for q in ids}, {
                            'single_choice','multiple_choice','fill_blank','judgment','code','short_answer'})
                        dest.append(ids)
                self.assertTrue(all(20 <= len(ids) <= 30 for ids in tasks))
                self.assertEqual(sum(20 <= len(ids) <= 30 for ids in exams), 4)
                self.assertEqual(sum(50 <= len(ids) <= 60 for ids in exams), 4)
                self.assertEqual(db.execute("""SELECT count(*) FROM (
                    SELECT a.assignment_id, a.student_id FROM answer a JOIN assignment t ON t.id=a.assignment_id
                    JOIN grading_task g ON a.id=g.answer_id GROUP BY a.assignment_id, a.student_id
                    HAVING count(distinct a.submitted_at) != 1 OR count(*) != json_array_length(t.question_ids)
                    OR min(unixepoch(a.submitted_at)) < unixepoch(t.start_time)
                    OR max(unixepoch(a.submitted_at)) > unixepoch(t.end_time)
                    OR max(unixepoch(g.completed_at)) > unixepoch()
                    OR min(unixepoch(g.completed_at)) < min(unixepoch(a.submitted_at))
                )""").fetchone()[0], 0)
                self.assertFalse(db.execute("""SELECT 1 FROM error_book e JOIN grading_task g ON e.grading_task_id=g.id
                    JOIN assignment a ON a.id=g.assignment_id
                    WHERE g.total_score>=g.full_score OR a.grades_published=0 OR e.student_id!=g.student_id""").fetchall())
                self.assertFalse(db.execute("""SELECT 1 FROM exam e LEFT JOIN exam_schedule s ON e.title=s.exam_name
                    WHERE s.id IS NULL OR s.course_id!=e.course_id OR s.exam_date!=substr(e.start_at,1,10)
                    OR s.start_time!=substr(e.start_at,12,5) OR s.end_time!=substr(e.end_at,12,5)""").fetchall())
                urgent = db.execute("""
                    SELECT count(*) FROM assignment a
                    WHERE unixepoch(start_time)<=unixepoch() AND unixepoch(end_time) BETWEEN unixepoch() AND unixepoch('now','+2 days')
                    AND NOT EXISTS (SELECT 1 FROM answer x WHERE x.assignment_id=a.id AND x.student_id=3 AND x.is_submitted=1)
                """).fetchone()[0]
                self.assertGreaterEqual(urgent, 1)
                self.assertEqual(db.execute('SELECT count(distinct end_time) FROM assignment WHERE grades_published=0').fetchone()[0], 16)
                return tasks, exams
        with tempfile.TemporaryDirectory() as directory:
            tasks, exams = inspect(Path(directory)/'first.db')
            other_tasks, other_exams = inspect(Path(directory)/'second.db')
            self.assertNotEqual(tasks, other_tasks)
            self.assertNotEqual(exams, other_exams)

    def test_new_seed_has_no_orphan_foreign_keys(self):
        with tempfile.TemporaryDirectory() as folder:
            database = Path(folder) / "fresh.db"
            result = self.seed(database)
            self.assertEqual(result.returncode, 0, result.stderr.decode("utf-8", errors="replace"))
            connection = sqlite3.connect(database)
            try:
                self.assertEqual(connection.execute("PRAGMA integrity_check").fetchall(), [("ok",)])
                self.assertEqual(connection.execute("PRAGMA foreign_key_check").fetchall(), [])
                self.assertGreater(connection.execute("SELECT count(*) FROM knowledge_mastery_log").fetchone()[0], 0)
                for table, count in [('user', 25), ('course_assistant', 4), ('assignment', 24), ('exam', 8), ('exam_enroll', 80)]:
                    self.assertEqual(connection.execute(f"SELECT count(*) FROM {table}").fetchone()[0], count)
                scopes = connection.execute("""
                    SELECT u.username, ca.course_id FROM course_assistant ca
                    JOIN user u ON u.id=ca.assistant_id
                    WHERE u.role='assistant' AND u.is_active=1 ORDER BY u.username, ca.course_id
                """).fetchall()
                self.assertEqual(scopes, [('ta_demo_1', 1), ('ta_demo_1', 2), ('ta_demo_2', 3), ('ta_demo_2', 4)])
                self.assertFalse(connection.execute("""
                    SELECT 1 FROM grading_task g JOIN question q ON q.id=g.question_id
                    JOIN assignment a ON a.id=g.assignment_id
                    WHERE g.question_type != q.question_type OR g.knowledge_point_id != q.knowledge_point_id
                    OR g.question_id NOT IN (SELECT value FROM json_each(a.question_ids))
                    OR q.course_id != a.course_id
                """).fetchall())
                self.assertFalse(connection.execute("""
                    SELECT 1 FROM grading_task GROUP BY assignment_id,student_id HAVING sum(full_score) != 100
                """).fetchall())
                self.assertFalse(connection.execute("""
                    SELECT 1 FROM exam_enroll e JOIN user u ON e.student_id=u.id WHERE u.class_id != e.class_id
                """).fetchall())
            finally:
                connection.close()


if __name__ == "__main__":
    unittest.main()
