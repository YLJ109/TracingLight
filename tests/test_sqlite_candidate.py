import importlib.util
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("candidate", ROOT / "services/maintenance/prepare_sqlite_copy.py")
candidate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(candidate)


class CandidateTests(unittest.TestCase):
    def test_quarantine_retains_full_records_and_source_bytes(self):
        with tempfile.TemporaryDirectory() as folder:
            source, target = Path(folder) / "source.db", Path(folder) / "candidate.db"
            connection = sqlite3.connect(source)
            connection.executescript("""CREATE TABLE knowledge_point(id INTEGER PRIMARY KEY);
                CREATE TABLE knowledge_mastery_log(id INTEGER PRIMARY KEY, knowledge_point_id INTEGER REFERENCES knowledge_point(id), mastery_rate REAL);
                INSERT INTO knowledge_point VALUES(1);
                INSERT INTO knowledge_mastery_log VALUES(10,1,80),(11,999,50);""")
            connection.close()
            before = source.read_bytes()
            self.assertEqual(candidate.prepare(source, target), 1)
            self.assertEqual(source.read_bytes(), before)
            connection = sqlite3.connect(target)
            try:
                self.assertEqual(connection.execute('PRAGMA foreign_key_check').fetchall(), [])
                self.assertEqual(connection.execute('SELECT id FROM knowledge_mastery_log').fetchall(), [(10,)])
                archived = json.loads(connection.execute('SELECT record_json FROM migration_quarantine').fetchone()[0])
                self.assertEqual(archived, {"id": 11, "knowledge_point_id": 999, "mastery_rate": 50.0})
            finally:
                connection.close()
            with self.assertRaises(ValueError):
                candidate.prepare(source, target)
            with self.assertRaises(ValueError):
                candidate.prepare(source, source)


if __name__ == '__main__':
    unittest.main()
