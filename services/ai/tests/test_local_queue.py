"""Exercise real Celery delivery without requiring Docker, Redis or provider credentials."""
import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

from celery.contrib.testing.worker import start_worker

from tracinglight_ai.api import Submission, cancel, status, submit
from tracinglight_ai.runtime import app, connect, dispatch


class LocalQueueTest(unittest.TestCase):
    @unittest.skipUnless(os.getenv("REDIS_URL") == "memory://", "requires isolated memory broker")
    def test_recovery_duplicate_delivery_and_cancel(self):
        def job():
            return Submission(id=uuid4(), messages=[{"role": "user", "content": "synthetic"}])

        self.assertEqual(app.conf.broker_url, "memory://")
        with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ, {
            "AI_JOBS_PATH": str(Path(folder) / "jobs.db"),
            "ZHIPU_API_KEY": "synthetic",
        }):
            recovered, cancelled = job(), job()
            submit(recovered)
            submit(cancelled)
            with connect() as db:
                db.execute("UPDATE jobs SET state='running', lease=1, attempt=1 WHERE id=?",
                           (str(recovered.id),))
            # Queue duplicates before starting the consumer, then cancel a queued job.
            dispatch()
            dispatch()
            cancel(cancelled.id)
            reply = {"message": {"content": "ok"}, "finish_reason": "stop"}
            with patch("tracinglight_ai.workflow.call_provider", return_value=reply) as provider:
                with start_worker(app, pool="solo", perform_ping_check=False, shutdown_timeout=12):
                    deadline = time.monotonic() + 10
                    while time.monotonic() < deadline and status(recovered.id)["state"] != "succeeded":
                        time.sleep(0.1)
                self.assertEqual(status(recovered.id)["result"], "ok")
                self.assertEqual(status(cancelled.id)["state"], "cancelled")
                self.assertEqual(provider.call_count, 1)
                with connect() as db:
                    count = db.execute("SELECT attempt FROM jobs WHERE id=?", (str(recovered.id),)).fetchone()[0]
                    self.assertEqual(count, 2)
