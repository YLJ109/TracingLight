"""Build an isolated private-attachment candidate from offline database and upload snapshots."""
import argparse
import json
import os
import re
import secrets
import shutil
import sqlite3
from contextlib import closing
from pathlib import Path

if __package__:
    from . import upload_snapshot as snapshot
else:
    import upload_snapshot as snapshot


LEGACY = re.compile(r"uploads/([0-9]{13}-[0-9a-f]{16}\.[a-z0-9]+)")
PRIVATE = re.compile(r"api/assignment-attachments/([1-9][0-9]*-[0-9a-f]{32}\.[a-z0-9]+)")


class Rejected(Exception):
    pass


def require(ok, reason):
    if not ok:
        raise Rejected(reason)


def regular(path):
    snapshot.check_name(path.name)
    file = snapshot.directory(path.parent) / path.name
    require(not snapshot.is_directory(file), "expected_regular_file")
    return file


def check_database(db):
    require(db.execute("PRAGMA integrity_check").fetchone()[0] == "ok", "integrity_check_failed")
    require(db.execute("PRAGMA foreign_key_check").fetchone() is None, "foreign_key_violation")


def unique_keys(pairs):
    result = dict(pairs)
    require(len(result) == len(pairs), "duplicate_json_key")
    return result


def plan(db, files):
    owners, updates = {}, []
    check_database(db)
    has_jobs = db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='grading_job'").fetchone()
    rows = db.execute("""
        SELECT a.id, a.assignment_id, a.student_id, a.question_id, a.student_answer, w.question_ids,
               s.role='student' AND s.is_active=1 AND s.class_id=c.class_id
               AND c.teacher_id=w.teacher_id AND q.course_id=c.id
               AND (NOT EXISTS (SELECT 1 FROM course_roster_policy p WHERE p.course_id=c.id AND p.manual=1)
                    OR EXISTS (SELECT 1 FROM course_member m WHERE m.course_id=c.id AND m.student_id=s.id))
        FROM answer a JOIN question q ON q.id=a.question_id
        LEFT JOIN assignment w ON w.id=a.assignment_id
        LEFT JOIN course c ON c.id=w.course_id LEFT JOIN user s ON s.id=a.student_id
        WHERE q.question_type='attachment' AND coalesce(a.student_answer,'')!='' ORDER BY a.id
    """)
    for aid, work, student, question, raw, questions, eligible in rows:
        data = json.loads(raw, object_pairs_hook=unique_keys)
        require(isinstance(data, dict) and isinstance(data.get("files", []), list), "invalid_attachment_answer")
        changed = False
        for item in data.get("files", []):
            require(isinstance(item, dict) and isinstance(item.get("path"), str), "invalid_attachment")
            path = item["path"]
            private = PRIVATE.fullmatch(path)
            if private:
                require(private[1].startswith(f"{student}-"), "private_owner_conflict")
                require("assignment-attachments/" + private[1] in files, "missing_private_file")
                continue
            legacy = LEGACY.fullmatch(path)
            require(legacy is not None, "invalid_legacy_path")
            require(eligible and 0 < student <= 9007199254740991 and question in json.loads(questions),
                    "assignment_scope_mismatch")
            require(path in files, "missing_legacy_file")
            file = files[path]
            require(type(item.get("size")) is int and file["bytes"] == item["size"]
                    and 0 < file["bytes"] <= 20 * 1024 * 1024,
                    "file_size_mismatch")
            owner = owners.setdefault(path, {"student_id": student, "sha256": file["sha256"],
                                              "answer_ids": [], "confirmed": False})
            require(owner["student_id"] == student, "conflicting_students")
            owner["answer_ids"].append(aid)
            changed = True
        if changed:
            if has_jobs:
                require(not db.execute("""SELECT 1 FROM grading_job WHERE assignment_id=? AND student_id=?
                    AND status IN ('queued','running')""", (work, student)).fetchone(), "grading_in_progress")
            updates.append((aid, work, student, question, raw, data))
    return owners, updates


def copy_files(source, entries, output, owners):
    # Only category directories remain publicly accessible. Never stage legacy files under public.
    paths = {}
    # Sorting creates the private directory before the first legacy file is copied into it.
    for entry in sorted(entries, key=lambda row: row.get("file") or row["directory"]):
        path = entry.get("file") or entry["directory"]
        category, _, child = path.partition("/")
        target = output / snapshot.LAYOUT[category] / child
        if "directory" in entry:
            target.mkdir(mode=0o700, parents=True)
            continue
        if category == "uploads" and "/" not in child:
            if path not in owners:
                continue
            name = str(owners[path]["student_id"]) + "-" + secrets.token_hex(16) + Path(child).suffix
            paths[path] = "api/assignment-attachments/" + name
            target = output / snapshot.LAYOUT["assignment-attachments"] / name
        original = regular(source / path)
        expected = entry["sha256"], entry["bytes"]
        require(snapshot.hash_file(original, target) == expected and snapshot.hash_file(target) == expected,
                "file_copy_mismatch")
    return paths


def rewrite(db, updates, paths):
    db.execute("PRAGMA foreign_keys=ON")
    with db:
        for aid, work, student, question, raw, data in updates:
            for item in data["files"]:
                item["path"] = paths.get(item["path"], item["path"])
            value = json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
            changed = db.execute("UPDATE answer SET student_answer=? WHERE id=? AND student_answer=?", (value, aid, raw))
            require(changed.rowcount == 1, "answer_changed")
            # Preserve historical answers from earlier submissions and all scoring fields.
            for table in ("grading_task", "error_book"):
                db.execute(f"""UPDATE {table} SET student_answer=? WHERE assignment_id=? AND student_id=?
                    AND question_id=? AND student_answer=?""", (value, work, student, question, raw))
        check_database(db)


def run(args):
    database = regular(args.database)
    source = snapshot.directory(args.snapshot)
    require(not any(os.path.lexists(str(database) + suffix) for suffix in ("-journal", "-wal", "-shm")),
            "use_standalone_database_snapshot")
    entries = snapshot.verify(source, args.sha256)
    files = {e["file"]: e for e in entries if "file" in e}
    digest = snapshot.hash_file(database)[0]
    with closing(sqlite3.connect(database.as_uri() + "?mode=ro&immutable=1", uri=True)) as db:
        owners, updates = plan(db, files)
        review = {"database_sha256": digest, "manifest_sha256": args.sha256, "files": owners}
        sources = [source, database.parent]
        if args.review:
            target = snapshot.output_path(args.review, sources)
            with os.fdopen(os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w", encoding="utf8") as out:
                json.dump(review, out, indent=2)
        if args.output:
            approved = json.loads(regular(args.approved).read_text(encoding="utf-8-sig"), object_pairs_hook=unique_keys)
            for owner in owners.values():
                owner["confirmed"] = True
            require(approved == review and all(item["confirmed"] is True for item in approved["files"].values()),
                    "missing_confirmation_or_snapshot_changed")
            target = snapshot.output_path(args.output, sources)
            target.mkdir(mode=0o700)
            try:
                paths = copy_files(source, entries, target, owners)
                with closing(sqlite3.connect(target / "data/tracinglight.db")) as candidate:
                    db.backup(candidate)
                    rewrite(candidate, updates, paths)
                require(snapshot.hash_file(database)[0] == digest, "database_changed")
            except BaseException:
                shutil.rmtree(target)
                raise
    return {"mode": "candidate" if args.output else "review" if args.review else "dry_run",
            "files": len(owners), "answers": len(updates),
            "unreferenced_root_files": sum(path.startswith("uploads/") and path.count("/") == 1
                                           and path not in owners for path in files)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database", type=Path, required=True)
    parser.add_argument("--snapshot", type=Path, required=True)
    parser.add_argument("--sha256", required=True, help="Trusted upload snapshot manifest digest")
    options = parser.add_mutually_exclusive_group()
    options.add_argument("--review", type=Path, help="Write a new restricted owner checklist")
    options.add_argument("--output", type=Path, help="Create an isolated migration candidate")
    parser.add_argument("--approved", type=Path, help="Independently verified owner checklist")
    args = parser.parse_args()
    if bool(args.approved) != bool(args.output):
        parser.error("--output requires --approved and vice versa")
    try:
        print(json.dumps(run(args)))
    except Rejected as exc:
        parser.exit(1, f"Migration rejected: {exc}\n")
    except (OSError, ValueError, TypeError, RecursionError, sqlite3.Error):
        parser.exit(1, "Migration rejected: check snapshot hashes, input format, schema and destination.\n")
