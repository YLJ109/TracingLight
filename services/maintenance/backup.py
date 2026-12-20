"""Read-only SQLite backup and reproducible route inventory. No application imports."""
import argparse
import os
import hashlib
import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

if __package__:
    from .upload_snapshot import backup as backup_files, check_name, is_directory
else:
    from upload_snapshot import backup as backup_files, check_name, is_directory

ROOT = Path(__file__).resolve().parents[2]


def backup_directory():
    base = Path(os.environ.get("TRACINGLIGHT_BACKUP_DIR") or ROOT / "data/backups").absolute()
    if any(part.casefold() == "public" for part in base.parts):
        raise ValueError("Public destination")
    for name in base.parts[1:]:
        check_name(name)
    for folder in [*reversed(base.parents), base]:
        if not os.path.lexists(folder):
            folder.mkdir(mode=0o700, exist_ok=True)
        if not is_directory(folder):
            raise ValueError("Expected a directory")
    target = base / ("snapshot-" + datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ"))
    target.mkdir(mode=0o700)
    return target


def inspect_database(connection):
    tables = [row[0] for row in connection.execute(
        "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
    )]
    return {
        "integrity": [r[0] for r in connection.execute("PRAGMA integrity_check")],
        "foreign_key_violations": len(connection.execute("PRAGMA foreign_key_check").fetchall()),
        "foreign_key_details": [list(r) for r in connection.execute("PRAGMA foreign_key_check")],
        "rows": {name: connection.execute(
            'SELECT count(*) FROM "' + name.replace('"', '""') + '"'
        ).fetchone()[0] for name in tables},
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=os.environ.get("DATABASE_PATH") or "data/tracinglight.db")
    parser.add_argument("--with-files", action="store_true")
    args = parser.parse_args()
    source = (ROOT / args.source).resolve()
    if not source.is_file():
        raise SystemExit("Existing database not found; nothing was created.")
    try:
        target = backup_directory()
    except (OSError, ValueError):
        raise SystemExit("Use a writable private backup directory outside public, without links.") from None
    backup = target / "tracinglight.db"
    # SQLite backup handles WAL consistently. Never initializes or seeds the source.
    with sqlite3.connect(source.as_uri() + "?mode=ro", uri=True) as original:
        with sqlite3.connect(backup) as copied:
            original.backup(copied)
    with sqlite3.connect(backup.as_uri() + "?mode=ro", uri=True) as restored:
        report = inspect_database(restored)
    report["backup_sha256"] = hashlib.sha256(backup.read_bytes()).hexdigest()
    if report["integrity"] != ["ok"] or report["foreign_key_violations"]:
        raise SystemExit("Database needs review; source remains untouched.")
    if args.with_files:
        uploads=ROOT / (os.environ.get("TL_PUBLIC_UPLOAD_DIR") or "public/uploads")
        attachments=ROOT / (os.environ.get("ASSIGNMENT_ATTACHMENT_DIR") or "data/assignment-attachments")
        # A new service may have no uploads yet. Keep those roots empty in the snapshot.
        empty=target / "empty"
        empty.mkdir()
        for label in ("uploads", "attachments"):
            (empty / label).mkdir()
        try:
            digest, _=backup_files(uploads if os.path.lexists(uploads) else empty / "uploads",
                                   attachments if os.path.lexists(attachments) else empty / "attachments",
                                   target / "files")
            report["files_sha256"]=digest
        finally:
            (empty / "uploads").rmdir()
            (empty / "attachments").rmdir()
            empty.rmdir()
    pages = sorted(ROOT.joinpath("src/app").rglob("page.tsx"))
    apis = sorted(ROOT.joinpath("src/app/api").rglob("route.ts"))
    lines = ["# 备份与路由清单", "", "自动生成页面/API清单；存在不等于功能验收通过。", "",
             f"页面：{len(pages)}；API：{len(apis)}。", "",
             "| 原页面 | 验收状态 |", "|---|---|"]
    for page in pages:
        route = "/" + page.parent.relative_to(ROOT / "src/app").as_posix().replace(".", "")
        lines.append(f"| `{route}` | 待三端浏览器验收 |")
    lines += ["", "## API 清单", ""]
    lines += ["- `/api/" + p.parent.relative_to(ROOT / "src/app/api").as_posix() + "`" for p in apis]
    lines += ["", "## 数据检查", "", f"恢复副本 integrity_check：{report['integrity']}。",
              f"外键违规：{report['foreign_key_violations']}；表数：{len(report['rows'])}。",
              "备份及逐表行数保存在被 Git 忽略的 data/backups/snapshot-*；不将用户记录写入文档。", ""]
    (target / "routes.md").write_text("\n".join(lines), encoding="utf-8")
    (target / "manifest.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"backup": str(backup), "tables": len(report["rows"]),
                      "integrity": report["integrity"], "foreign_key_violations": report["foreign_key_violations"]}))


if __name__ == "__main__":
    main()
