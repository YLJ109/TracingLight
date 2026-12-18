import os
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

from fastapi import HTTPException

from tracinglight_ai.api import Submission, cancel, status, submit
from tracinglight_ai.runtime import connect, dispatch, execute


class JobLifetimeTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.path = Path(self.folder.name) / 'jobs.db'
        self.enterContext(patch.dict(os.environ, AI_JOBS_PATH=str(self.path), AI_JOB_RETENTION_DAYS='0',
                                     AI_PROVIDER='legacy', ZHIPU_MODEL='glm-4.7-flash', ZHIPU_API_KEY='synthetic'))
        self.broker = self.enterContext(patch.object(execute, 'apply_async'))
        self.provider = self.enterContext(patch('tracinglight_ai.workflow.call_provider',
                                                return_value={'message': {'content': 'ok'}}))

    def job(self):
        item = Submission(id=uuid4(), messages=[{'role': 'user', 'content': 'synthetic'}])
        submit(item)
        return item

    def test_retention_is_opt_in_and_bounded(self):
        recent = self.job()
        cancel(recent.id)
        queued, running = self.job(), self.job()
        with connect() as db:
            db.execute("UPDATE jobs SET state='running', lease=1 WHERE id=?", (str(running.id),))
            db.execute("UPDATE jobs SET created=1")
            db.executemany("INSERT INTO jobs(id,payload,state,created,finished) VALUES(?, '{}', ?, 1, 1)",
                           [(str(uuid4()), state) for state in ('succeeded', 'failed', 'cancelled') for _ in range(34)])
        with self.assertLogs('tracinglight_ai.runtime', level='WARNING') as logs:
            for setting in ('0', '-1', 'nan', '1.5', ''):
                os.environ['AI_JOB_RETENTION_DAYS'] = setting
                dispatch()
        self.assertEqual(len(logs.output), 3)
        with connect() as db:
            self.assertEqual(db.execute('SELECT count(*) FROM jobs').fetchone()[0], 105)
        os.environ['AI_JOB_RETENTION_DAYS'] = '1'
        for size in (5, 3, 3):
            dispatch()
            with connect() as db:
                self.assertEqual(db.execute('SELECT count(*) FROM jobs').fetchone()[0], size)
        self.assertEqual(status(queued.id)['state'], 'queued')
        self.assertEqual(status(running.id)['state'], 'running')
        self.assertEqual(status(recent.id)['state'], 'cancelled')
        self.assertEqual(self.broker.call_count, 16)

    def test_cleanup_blocks_replays_and_preserves_newly_finished_jobs(self):
        item = self.job()
        with connect() as db:
            db.execute("UPDATE jobs SET created=1")
        execute.run(str(item.id))
        os.environ['AI_JOB_RETENTION_DAYS'] = '1'
        dispatch()
        self.assertEqual(status(item.id)['result'], 'ok')
        with connect() as db:
            db.execute('UPDATE jobs SET finished=1')
        dispatch()
        with self.assertRaises(HTTPException) as gone:
            submit(item)
        self.assertEqual(gone.exception.status_code, 410)
        execute.run(str(item.id))
        self.assertEqual(self.provider.call_count, 1)
        with connect() as db:
            self.assertEqual(db.execute('SELECT count(*) FROM jobs').fetchone()[0], 0)

    def test_legacy_database_gets_a_full_grace_period(self):
        legacy = sqlite3.connect(self.path)
        try:
            legacy.execute('''CREATE TABLE jobs (
                id TEXT PRIMARY KEY, payload TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'queued',
                result TEXT, error TEXT, lease REAL NOT NULL DEFAULT 0,
                attempt INTEGER NOT NULL DEFAULT 0, created REAL NOT NULL)''')
            legacy.execute("INSERT INTO jobs(id,payload,state,created) VALUES('old','{}','failed',1)")
            legacy.commit()
        finally:
            legacy.close()
        os.environ['AI_JOB_RETENTION_DAYS'] = '1'
        dispatch()
        with connect() as db:
            stamp = db.execute('SELECT finished FROM jobs').fetchone()[0]
            self.assertGreater(stamp, 1)
        dispatch()
        with connect() as db:
            self.assertEqual(db.execute('SELECT finished FROM jobs').fetchone()[0], stamp)

    def interrupt(self, item):
        # A process loss between receiving the paid response and validating it.
        from tracinglight_ai.workflow import workflow
        stream = workflow.stream

        def crash(*args, **kwargs):
            for step in stream(*args, **kwargs):
                yield step
                if 'choice' in step.get('request_model', {}):
                    raise SystemExit()

        with patch.object(workflow, 'stream', crash):
            with self.assertRaises(SystemExit):
                execute.run(str(item.id))
        with connect() as db:
            db.execute("UPDATE jobs SET lease=1 WHERE id=?", (str(item.id),))
        self.assertEqual(status(item.id), {'state': 'running', 'result': None, 'error': None})

    def test_restart_reuses_saved_response(self):
        item = self.job()
        self.interrupt(item)
        execute.run(str(item.id))
        self.assertEqual(status(item.id)['result'], 'ok')
        self.assertEqual(self.provider.call_count, 1)
        with connect() as db:
            self.assertEqual(tuple(db.execute('SELECT attempt,checkpoint FROM jobs').fetchone()), (2, None))

    def test_cancel_discards_saved_response(self):
        item = self.job()
        self.interrupt(item)
        cancel(item.id)
        execute.run(str(item.id))
        self.assertEqual(status(item.id)['state'], 'cancelled')
        with connect() as db:
            self.assertIsNone(db.execute('SELECT checkpoint FROM jobs').fetchone()[0])

    def test_changed_model_cannot_reuse_checkpoint(self):
        item = self.job()
        self.interrupt(item)
        os.environ['ZHIPU_MODEL'] = 'another-model'
        execute.run(str(item.id))
        self.assertEqual(status(item.id)['state'], 'failed')
        self.assertEqual(self.provider.call_count, 1)

    def test_recovery_still_rejects_truncated_output(self):
        item = self.job()
        self.provider.return_value = {'message': {'content': 'partial'}, 'finish_reason': 'length'}
        self.interrupt(item)
        execute.run(str(item.id))
        self.assertEqual(status(item.id), {'state': 'failed', 'result': None, 'error': 'AI_EXECUTION_FAILED'})
        self.assertEqual(self.provider.call_count, 1)

    def test_superseded_worker_cannot_checkpoint_or_complete(self):
        item = self.job()

        def late_result(_):
            with connect() as db:
                db.execute("UPDATE jobs SET attempt=attempt+1 WHERE id=?", (str(item.id),))
            return {'message': {'content': 'stale'}}

        self.provider.side_effect = late_result
        execute.run(str(item.id))
        with connect() as db:
            row = db.execute('SELECT state,attempt,checkpoint,result,finished FROM jobs').fetchone()
            self.assertEqual(tuple(row), ('running', 2, None, None, None))
