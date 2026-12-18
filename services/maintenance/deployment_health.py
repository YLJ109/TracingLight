"""Check a TracingLight deployment and its local SQLite snapshot without credentials."""
import argparse
import http.client
import json
import os
import shutil
import sqlite3
import ssl
import time
from contextlib import closing
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[2]


def origin(value):
    url = urlsplit(value)
    if (url.username is not None or not url.hostname or url.path not in ("", "/")
            or url.query or url.fragment or url.port == 0
            or any(c.isspace() or c == "\\" for c in value)):
        raise ValueError
    if url.scheme != "https" and not (
        url.scheme == "http" and url.hostname in ("localhost", "127.0.0.1", "::1")
    ):
        raise ValueError
    return url


def check_web(url, metrics, alerts, min_cert_days):
    tls = url.scheme == "https"
    metrics["tls"] = tls
    for name, path in (("login", "/"), ("demo", "/api/auth/login"), ("account", "/api/account")):
        if tls:
            client = http.client.HTTPSConnection(url.hostname, url.port, timeout=5,
                                                  context=ssl.create_default_context())
        else:
            client = http.client.HTTPConnection(url.hostname, url.port, timeout=5)
        with closing(client):
            client.connect()
            if tls and name == "login":
                expiry = ssl.cert_time_to_seconds(client.sock.getpeercert()["notAfter"])
                metrics["cert_days"] = int((expiry - time.time()) // 86400)
                if metrics["cert_days"] < min_cert_days:
                    alerts.append("certificate_expiring")
            client.request("GET", path, headers={"Cache-Control": "no-cache", "Connection": "close"})
            with client.getresponse() as response:
                metrics[name + "_http"] = response.status
                if name == "login":
                    if response.status != 200 or b'id="login-heading"' not in response.read(512 * 1024):
                        alerts.append("login_unavailable")
                elif name == "demo":
                    try:
                        data = json.loads(response.read(65536)) if response.status == 200 else None
                    except (ValueError, RecursionError):
                        data = None
                    if not isinstance(data, dict) or not isinstance(data.get("users"), list):
                        alerts.append("demo_check_failed")
                    elif data["users"]:
                        alerts.append("demo_accounts_exposed")
                elif response.status != 401:
                    alerts.append("account_expected_401")


def queue_metrics(source):
    # Only aggregate the states the two consumers can actually claim.
    now = int(time.time() * 1000)
    with closing(sqlite3.connect(source.as_uri() + "?mode=ro", uri=True, timeout=2)) as db:
        db.execute("BEGIN")
        exam, manual, oldest_exam, invalid = db.execute("""
            SELECT count(*) FILTER (WHERE status='queued'), count(*) FILTER (WHERE status='pending'),
                   min(CAST(strftime('%s', created_at) AS INTEGER)) FILTER (WHERE status='queued'),
                   count(*) FILTER (WHERE status='queued' AND strftime('%s', created_at) IS NULL)
            FROM exam_grading WHERE teacher_override_score IS NULL AND status IN ('queued','pending')
        """).fetchone()
        # grading_job is created by the worker on its first tick, not by the seed.
        initialized = db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='grading_job'").fetchone()
        queued = running = expired = 0
        oldest = None
        if initialized:
            queued, running, expired, oldest, bad_jobs = db.execute("""
                SELECT count(*) FILTER (WHERE status='queued'), count(*) FILTER (WHERE status='running'),
                       count(*) FILTER (WHERE status='running' AND lease <= ?),
                       min(created_at) FILTER (WHERE status='queued'),
                       count(*) FILTER (WHERE (status='queued' AND typeof(created_at)!='integer')
                                          OR (status='running' AND typeof(lease)!='integer'))
                FROM grading_job WHERE status IN ('queued','running')
            """, (now,)).fetchone()
            invalid += bad_jobs
    if invalid:
        raise ValueError
    return {
        "assignment_queue_initialized": bool(initialized),
        "assignment_queued": queued, "assignment_running": running, "assignment_expired": expired,
        "assignment_wait_s": max(0, (now - oldest) // 1000) if queued else 0,
        "exam_queued": exam, "exam_manual": manual,
        "exam_wait_s": max(0, now // 1000 - oldest_exam) if exam else 0,
    }


def probe(args):
    metrics, alerts = {}, []
    try:
        check_web(args.url, metrics, alerts, args.min_cert_days)
    except ssl.SSLCertVerificationError:
        alerts.append("certificate_invalid")
    except ssl.SSLError:
        alerts.append("tls_failed")
    except (OSError, http.client.HTTPException, ValueError, KeyError):
        alerts.append("web_probe_failed")
    try:
        source = (ROOT / args.database).resolve()
    except (OSError, RuntimeError, ValueError):
        return {"ok": False, "alerts": alerts + ["database_path_invalid"], "metrics": metrics}
    try:
        metrics["free_mib"] = shutil.disk_usage(source.parent).free // (1024 * 1024)
        if metrics["free_mib"] < args.min_free_mib:
            alerts.append("disk_low")
    except OSError:
        alerts.append("disk_unavailable")
    try:
        metrics.update(queue_metrics(source))
        if metrics["assignment_expired"]:
            alerts.append("assignment_lease_expired")
        for kind in ("assignment", "exam"):
            if metrics[kind + "_queued"] > args.max_queued:
                alerts.append(kind + "_backlog")
            if metrics[kind + "_wait_s"] > args.max_wait_s:
                alerts.append(kind + "_stale")
    except (sqlite3.Error, OSError, ValueError):
        alerts.append("queue_unreadable")
    return {"ok": not alerts, "alerts": alerts, "metrics": metrics}


class SafeParser(argparse.ArgumentParser):
    def error(self, message):
        # Never echo supplied URLs, paths or unrecognized arguments to alert logs.
        self.exit(2, '{"ok":false,"alerts":["invalid_arguments"],"metrics":{}}\n')


def main():
    parser = SafeParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--url", required=True, type=origin, help="HTTPS origin or local loopback HTTP")
    parser.add_argument("--database", type=Path, default=os.getenv("DATABASE_PATH") or "data/tracinglight.db")
    parser.add_argument("--min-cert-days", type=int, default=14)
    parser.add_argument("--min-free-mib", type=int, default=1024)
    parser.add_argument("--max-queued", type=int, default=200)
    parser.add_argument("--max-wait-s", type=int, default=900)
    parser.add_argument("--notify-dir", type=Path,
                        help="Opt in to TL_HEALTH_WEBHOOK_URL using an existing private queue directory")
    args = parser.parse_args()
    if min(args.min_cert_days, args.min_free_mib, args.max_queued, args.max_wait_s) < 0:
        parser.error("negative threshold")
    report = probe(args)
    if args.notify_dir:
        if __package__:
            from .health_notifications import notify
        else:
            from health_notifications import notify
        delivery = notify(args.notify_dir, report["alerts"])
        report["notification"] = delivery
        if delivery["status"] not in ("sent", "unchanged"):
            report["ok"] = False
            report["alerts"].append("notification_" + delivery["status"])
    print(json.dumps(report))
    return int(not report["ok"])


if __name__ == "__main__":
    raise SystemExit(main())
