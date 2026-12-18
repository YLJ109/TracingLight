"""Opt-in HTTPS delivery of health transitions. One private queue per deployment."""
import http.client
import json
import os
import re
import secrets
import sqlite3
import ssl
import time
from contextlib import closing
from pathlib import Path
from urllib.parse import urlsplit

if __package__:
    from .upload_snapshot import is_directory, output_path
else:
    from upload_snapshot import is_directory, output_path


# Keep web responses, local metrics and arbitrary state-file content out of notifications.
CODES = frozenset({
    "certificate_expiring", "certificate_invalid", "tls_failed", "web_probe_failed",
    "login_unavailable", "demo_check_failed", "demo_accounts_exposed", "account_expected_401",
    "database_path_invalid", "disk_low", "disk_unavailable", "queue_unreadable",
    "assignment_lease_expired", "assignment_backlog", "assignment_stale", "exam_backlog", "exam_stale",
})


def webhook(value):
    url = urlsplit(value)
    if (url.scheme != "https" or not url.hostname or url.port == 0 or url.username is not None
            or "#" in value or not value.isascii() or any(ord(c) <= 32 or c in "\\\x7f" for c in value)):
        raise ValueError
    return url


def send(url, event):
    # Do not follow redirects or include an exception, receiver URL or response body in logs.
    client = http.client.HTTPSConnection(url.hostname, url.port, timeout=3, context=ssl.create_default_context())
    path = (url.path or "/") + ("?" + url.query if url.query else "")
    with closing(client):
        client.request("POST", path, body=json.dumps(event).encode(), headers={
            "Content-Type": "application/json", "Idempotency-Key": event["event_id"], "Connection": "close",
        })
        with client.getresponse() as response:
            return 200 <= response.status < 300


def checked_codes(values):
    if not isinstance(values, list) or any(not isinstance(code, str) or code not in CODES for code in values):
        raise ValueError
    return sorted(set(values))


def enqueue(db, alerts):
    with db:
        db.execute("BEGIN IMMEDIATE")
        db.execute("""CREATE TABLE IF NOT EXISTS health_events (
            seq INTEGER PRIMARY KEY, event_id TEXT NOT NULL, observed_at INTEGER NOT NULL,
            alerts TEXT NOT NULL, resolved TEXT NOT NULL, delivered INTEGER NOT NULL DEFAULT 0)""")
        last = db.execute("SELECT alerts FROM health_events ORDER BY seq DESC LIMIT 1").fetchone()
        previous = checked_codes(json.loads(last[0])) if last else []
        current = checked_codes(alerts)
        if current != previous:
            resolved = sorted(set(previous) - set(current))
            db.execute("""INSERT INTO health_events(event_id,observed_at,alerts,resolved)
                          VALUES(?,?,?,?)""", (secrets.token_hex(16), int(time.time()),
                                               json.dumps(current), json.dumps(resolved)))


def dispatch(db, url):
    sent = 0
    # Persist the event before sending. A timeout or lost acknowledgement reuses its id next run.
    for _ in range(2):
        with db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("""SELECT seq,event_id,observed_at,alerts,resolved FROM health_events
                                WHERE delivered=0 ORDER BY seq LIMIT 1""").fetchone()
            if not row:
                break
            seq, event_id, observed, active, cleared = row
            if not re.fullmatch("[a-f0-9]{32}", event_id) or not isinstance(observed, int):
                raise ValueError
            active = checked_codes(json.loads(active))
            event = {"service": "tracinglight", "event_id": event_id, "observed_at": observed,
                     "event": "firing" if active else "recovered", "alerts": active,
                     "resolved": checked_codes(json.loads(cleared))}
            try:
                if not send(url, event):
                    break
            except (OSError, ValueError, http.client.HTTPException):
                break
            db.execute("UPDATE health_events SET delivered=1 WHERE seq=?", (seq,))
            db.execute("DELETE FROM health_events WHERE seq<? AND delivered=1", (seq,))
            sent += 1
    pending = db.execute("SELECT count(*) FROM health_events WHERE delivered=0").fetchone()[0]
    return {"status": "pending" if pending else "sent" if sent else "unchanged", "sent": sent, "pending": pending}


def notify(state_dir, alerts):
    try:
        url = webhook(os.environ.get("TL_HEALTH_WEBHOOK_URL", ""))
    except ValueError:
        return {"status": "invalid_configuration"}
    try:
        state = output_path(state_dir / "tracinglight-health.sqlite", [])
        for suffix in ("", "-journal", "-wal", "-shm"):
            file = Path(str(state) + suffix)
            if os.path.lexists(file) and is_directory(file):
                raise ValueError
        with closing(sqlite3.connect(state, timeout=2)) as db:
            db.execute("PRAGMA trusted_schema=OFF")
            if db.execute("SELECT 1 FROM sqlite_master WHERE name!='health_events' OR type!='table'").fetchone():
                raise ValueError
            enqueue(db, alerts)
            return dispatch(db, url)
    except (OSError, ValueError, TypeError, RecursionError, sqlite3.Error):
        return {"status": "state_error"}
