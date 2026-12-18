"""Prepare a separate migration candidate; never repair the source in place."""
import argparse
import json
import sqlite3
from pathlib import Path


def prepare(source: Path, target: Path):
    source, target = source.resolve(strict=True), target.resolve()
    if source == target or target.exists():
        raise ValueError("Target must be a new file, separate from the source")
    target.parent.mkdir(parents=True, exist_ok=True)
    # Exclusive creation prevents accidental replacement of a concurrent backup.
    with target.open("xb"):
        pass
    original = sqlite3.connect(source.as_uri() + "?mode=ro", uri=True)
    candidate = sqlite3.connect(target)
    candidate.row_factory = sqlite3.Row
    try:
        original.backup(candidate)
        if candidate.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
            raise ValueError("Source is corrupt; candidate rejected")
        violations = candidate.execute("PRAGMA foreign_key_check").fetchall()
        if any(r[0] != "knowledge_mastery_log" or r[2] != "knowledge_point" for r in violations):
            raise ValueError("Unexpected foreign-key violations; candidate not repaired")
        candidate.execute("PRAGMA foreign_keys=ON")
        with candidate:
            candidate.execute("""CREATE TABLE IF NOT EXISTS migration_quarantine (
                source_table TEXT NOT NULL, source_rowid INTEGER NOT NULL,
                reason TEXT NOT NULL, record_json TEXT NOT NULL,
                quarantined_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY(source_table, source_rowid))""")
            for violation in violations:
                rowid = violation[1]
                row = candidate.execute("SELECT * FROM knowledge_mastery_log WHERE rowid=?", (rowid,)).fetchone()
                candidate.execute("INSERT INTO migration_quarantine(source_table,source_rowid,reason,record_json) VALUES(?,?,?,?)",
                                  ("knowledge_mastery_log", rowid, "missing knowledge_point", json.dumps(dict(row), ensure_ascii=False)))
                candidate.execute("DELETE FROM knowledge_mastery_log WHERE rowid=?", (rowid,))
            if candidate.execute("PRAGMA foreign_key_check").fetchall():
                raise ValueError("Candidate still violates foreign keys")
        return len(violations)
    finally:
        original.close()
        candidate.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--target", type=Path, required=True)
    args = parser.parse_args()
    count = prepare(args.source, args.target)
    print(json.dumps({"candidate": str(args.target), "quarantined": count, "source_modified": False}))
