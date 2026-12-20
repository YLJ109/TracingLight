import json
import os
import shutil
import sqlite3
import ssl
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from services.maintenance import deployment_health as health


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        code, body = self.server.routes[self.path]
        self.send_response(code)
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


class Receiver(BaseHTTPRequestHandler):
    def do_POST(self):
        body = self.rfile.read(int(self.headers["Content-Length"]))
        self.server.received.append((self.headers["Idempotency-Key"], json.loads(body)))
        status = self.server.replies.pop(0) if self.server.replies else 204
        self.send_response(status)
        if status == 302:
            self.send_header("Location", "/elsewhere")
        self.end_headers()
        if status != 204:
            self.wfile.write(b"sensitive-placeholder")

    def log_message(self, *args):
        pass


class DeploymentHealthTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.db = Path(folder.name).resolve() / "synthetic.db"
        self.sql("""
            CREATE TABLE exam_grading(status TEXT, teacher_override_score REAL, created_at TEXT);
            INSERT INTO exam_grading VALUES ('pending',NULL,'2001-01-01'),('queued',0,'2001-01-01');
            CREATE TABLE grading_job(status TEXT, lease INTEGER, created_at INTEGER);
            INSERT INTO grading_job VALUES ('completed',0,0),('running',9999999999999,0);
        """)
        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        server.routes = self.routes = {
            "/": (200, b'<h1 id="login-heading">'),
            "/api/auth/login": (200, b'{"users":[]}'),
            "/api/account": (401, b""),
        }
        self.url = "http://127.0.0.1:" + str(server.server_port)
        threading.Thread(target=server.serve_forever, args=(0.02,), daemon=True).start()

    def sql(self, script):
        with closing(sqlite3.connect(self.db)) as db:
            db.executescript(script)

    def run_cli(self, code, *options, url=None, env=None):
        command = [sys.executable, "-B", health.__file__, "--url", url or self.url,
                   "--database", str(self.db), "--min-free-mib", "0", *options]
        result = subprocess.run(command, capture_output=True, text=True, timeout=10,
                                env={**os.environ, "TL_HEALTH_WEBHOOK_URL": "", **(env or {})})
        output = result.stdout + result.stderr
        self.assertNotIn("sensitive-placeholder", output)
        self.assertNotIn(str(self.db), output)
        self.assertEqual(result.returncode, code, output)
        report = json.loads(output)
        self.assertEqual(report["ok"], code == 0)
        return report

    def receiver(self, *replies):
        # Generate a short-lived loopback fixture. No existing keys, external domains or insecure TLS flags.
        openssl = shutil.which("openssl")
        if not openssl and os.name == "nt":
            git = shutil.which("git")
            if git:
                openssl = Path(git).resolve().parents[1] / "usr/bin/openssl.exe"
        self.assertTrue(openssl and Path(openssl).is_file(), "OpenSSL is needed for the temporary TLS fixture")
        cert, key = self.db.parent / "fixture.crt", self.db.parent / "fixture.key"
        subprocess.run([openssl, "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
                        "-subj", "/CN=localhost", "-addext", "subjectAltName=IP:127.0.0.1",
                        "-keyout", key, "-out", cert], capture_output=True, check=True, timeout=15)
        server = ThreadingHTTPServer(("127.0.0.1", 0), Receiver)
        self.addCleanup(server.server_close)
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(cert, key)
        server.socket = context.wrap_socket(server.socket, server_side=True)
        server.received, server.replies = [], list(replies)
        threading.Thread(target=server.serve_forever, args=(0.02,), daemon=True).start()
        self.addCleanup(server.shutdown)
        endpoint = f"https://127.0.0.1:{server.server_port}/hook?token=sensitive-placeholder"
        return server.received, {"TL_HEALTH_WEBHOOK_URL": endpoint, "SSL_CERT_FILE": str(cert)}

    def test_tls_transitions_only_forward_sanitized_codes(self):
        received, env = self.receiver(204, 204, 503, 204)
        notify = ("--notify-dir", str(self.db.parent))
        low = ("--min-free-mib", "999999999999")
        self.assertNotIn("notification", self.run_cli(1, *low, env=env))
        self.run_cli(2, "--notify", self.db.parent, *low, env=env)
        self.assertEqual(self.run_cli(0, *notify, env=env)["notification"]["status"], "unchanged")
        self.assertFalse(received)
        self.routes["/api/auth/login"] = (200, b'{"users":[{"password":"sensitive-placeholder"}]}')
        self.assertEqual(self.run_cli(1, *notify, *low, env=env)["notification"]["sent"], 1)
        self.assertEqual(self.run_cli(1, *notify, *low, env=env)["notification"]["status"], "unchanged")
        self.run_cli(1, *notify, env=env)
        self.routes["/api/auth/login"] = (200, b'{"users":[]}')
        self.assertEqual(self.run_cli(1, *notify, env=env)["alerts"], ["notification_pending"])
        self.assertEqual(self.run_cli(0, *notify, env=env)["notification"]["sent"], 1)
        self.run_cli(0, *notify, env=env)
        self.assertEqual(len(received), 4)
        self.assertEqual(received[2], received[3])
        for identity, event in received:
            self.assertEqual(identity, event["event_id"])
            self.assertEqual(set(event), {"service", "event_id", "observed_at", "event", "alerts", "resolved"})
        self.assertEqual([event["event"] for _, event in received], ["firing", "firing", "recovered", "recovered"])
        self.assertEqual(received[0][1]["alerts"], ["demo_accounts_exposed", "disk_low"])
        self.assertEqual(received[1][1]["resolved"], ["disk_low"])
        self.assertEqual(received[2][1]["resolved"], ["demo_accounts_exposed"])
        self.assertNotIn("sensitive-placeholder", json.dumps(received))
        self.assertNotIn(b"sensitive-placeholder", (self.db.parent / "tracinglight-health.sqlite").read_bytes())

    def test_durable_retry_and_recovery_do_not_follow_redirects(self):
        received, env = self.receiver(503, 302, 204, 204)
        notify = ("--notify-dir", str(self.db.parent))
        self.routes["/"] = (503, b"")
        for attempt in (1, 2):
            report = self.run_cli(1, *notify, env=env)
            self.assertIn("notification_pending", report["alerts"])
            self.assertEqual(report["notification"]["pending"], 1)
            self.assertEqual(len(received), attempt)
        self.routes["/"] = (200, b'<h1 id="login-heading">')
        self.assertEqual(self.run_cli(0, *notify, env=env)["notification"]["sent"], 2)
        self.assertEqual(received[0], received[1])
        self.assertEqual(received[0], received[2])
        self.assertNotEqual(received[0][0], received[3][0])
        self.assertEqual(received[3][1]["event"], "recovered")

    def test_untrusted_tls_configuration_and_invalid_state_fail_closed(self):
        received, env = self.receiver()
        notify = ("--notify-dir", str(self.db.parent))
        for value in ("", self.url, "https://user:sensitive-placeholder@127.0.0.1/", "https://127.0.0.1/#x"):
            report = self.run_cli(1, *notify, env={"TL_HEALTH_WEBHOOK_URL": value})
            self.assertIn("notification_invalid_configuration", report["alerts"])
        public = self.db.parent / "public"
        public.mkdir()
        self.assertIn("notification_state_error", self.run_cli(1, "--notify-dir", public, env=env)["alerts"])
        self.assertFalse(list(public.iterdir()))
        self.routes["/"] = (503, b"")
        report = self.run_cli(1, *notify, env={"TL_HEALTH_WEBHOOK_URL": env["TL_HEALTH_WEBHOOK_URL"]})
        self.assertIn("notification_pending", report["alerts"])
        with closing(sqlite3.connect(self.db.parent / "tracinglight-health.sqlite")) as db, db:
            db.execute("UPDATE health_events SET alerts=?", ('["sensitive-placeholder"]',))
        self.assertIn("notification_state_error", self.run_cli(1, *notify, env=env)["alerts"])
        self.assertFalse(received)

    def test_read_only_fresh_running_and_manual_are_healthy(self):
        before = self.db.read_bytes()
        report = self.run_cli(0, "--max-queued", "0")
        self.assertEqual(self.db.read_bytes(), before)
        self.assertEqual(report["metrics"]["assignment_running"], 1)
        self.assertEqual(report["metrics"]["exam_manual"], 1)
        self.assertEqual(report["metrics"]["exam_queued"], 0)
        self.sql("DROP TABLE grading_job")
        self.assertFalse(self.run_cli(0)["metrics"]["assignment_queue_initialized"])

    def test_both_queues_and_low_disk_are_reported_together(self):
        self.sql("""
            INSERT INTO grading_job VALUES ('queued',0,1000),('running',1,1000);
            INSERT INTO exam_grading VALUES ('queued',NULL,'2001-01-01 00:00:00');
        """)
        report = self.run_cli(1, "--max-queued", "0", "--min-free-mib", "999999999999")
        self.assertCountEqual(report["alerts"], [
            "assignment_backlog", "assignment_stale", "assignment_lease_expired",
            "exam_backlog", "exam_stale", "disk_low",
        ])

    def test_missing_or_broken_database_is_not_initialized(self):
        self.sql("INSERT INTO exam_grading VALUES ('queued',NULL,'not-a-date')")
        self.assertEqual(self.run_cli(1)["alerts"], ["queue_unreadable"])
        self.sql("DROP TABLE exam_grading")
        self.assertEqual(self.run_cli(1)["alerts"], ["queue_unreadable"])
        self.db.unlink()
        self.assertEqual(self.run_cli(1)["alerts"], ["queue_unreadable"])
        self.assertFalse(self.db.exists())

    def test_queue_threshold_units_and_timeout(self):
        self.sql("""
            INSERT INTO grading_job VALUES ('queued',0,1699999100000);
            INSERT INTO exam_grading VALUES ('queued',NULL,datetime(1699999100, 'unixepoch'));
        """)
        args = SimpleNamespace(url=health.origin(self.url), database=self.db, min_free_mib=0,
                               min_cert_days=14, max_queued=1, max_wait_s=900)
        with patch.object(health.time, "time", return_value=1700000000):
            report = health.probe(args)
            self.assertEqual(report["alerts"], [])
            self.assertEqual(report["metrics"]["assignment_wait_s"], 900)
            self.assertEqual(report["metrics"]["exam_wait_s"], 900)
        with patch.object(health.time, "time", return_value=1700000001), \
                patch.object(health.http.client.HTTPConnection, "connect", side_effect=TimeoutError):
            self.assertCountEqual(health.probe(args)["alerts"], [
                "web_probe_failed", "assignment_stale", "exam_stale",
            ])

    def test_unexpected_service_responses_do_not_leak_bodies(self):
        self.routes["/"] = (302, b"")
        self.routes["/api/auth/login"] = (200, b'{"users":[{"password":"sensitive-placeholder"}]}')
        self.routes["/api/account"] = (200, b"sensitive-placeholder")
        self.assertEqual(self.run_cli(1)["alerts"], [
            "login_unavailable", "demo_accounts_exposed", "account_expected_401",
        ])
        self.routes["/api/auth/login"] = (200, b"<html>sensitive-placeholder</html>")
        self.assertIn("demo_check_failed", self.run_cli(1)["alerts"])

    def test_rejects_remote_plaintext_and_credential_urls(self):
        for value in ("http://example.invalid", "https://user:sensitive-placeholder@example.invalid",
                      "https://example.invalid/?q=sensitive-placeholder"):
            self.assertEqual(self.run_cli(2, url=value)["alerts"], ["invalid_arguments"])

    @patch.object(health.http.client, "HTTPSConnection")
    def test_tls_verification_and_expiry(self, connection):
        url = health.origin("https://example.invalid")
        client = connection.return_value
        client.sock.getpeercert.return_value = {
            "notAfter": time.strftime("%b %d %H:%M:%S %Y GMT", time.gmtime(time.time() + 86400))
        }
        response = client.getresponse.return_value.__enter__.return_value
        response.status = 200
        response.read.side_effect = [b'id="login-heading"', b'{"users":[]}']
        alerts = []
        health.check_web(url, {}, alerts, 14)
        self.assertIn("certificate_expiring", alerts)
        context = connection.call_args.kwargs["context"]
        self.assertTrue(context.check_hostname)
        self.assertEqual(context.verify_mode, ssl.CERT_REQUIRED)
        client.connect.side_effect = ssl.SSLCertVerificationError("sensitive-placeholder")
        args = SimpleNamespace(url=url, database=self.db, min_free_mib=0, min_cert_days=14,
                               max_queued=0, max_wait_s=0)
        self.assertEqual(health.probe(args)["alerts"], ["certificate_invalid"])


if __name__ == "__main__":
    unittest.main()
