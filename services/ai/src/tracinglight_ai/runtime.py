import json
import logging
import os
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path

from celery import Celery

app = Celery('tracinglight', broker=os.environ.get('REDIS_URL', 'redis://localhost:6379/0'))
app.conf.update(task_serializer='json', accept_content=['json'], task_acks_late=True,
                task_reject_on_worker_lost=True, worker_prefetch_multiplier=1,
                broker_transport_options={'visibility_timeout': 300}, task_ignore_result=True)

logger = logging.getLogger(__name__)


def initialize(db):
    db.execute('PRAGMA journal_mode=WAL')
    db.execute('''CREATE TABLE IF NOT EXISTS jobs (
        id TEXT PRIMARY KEY, payload TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'queued',
        result TEXT, error TEXT, lease REAL NOT NULL DEFAULT 0,
        attempt INTEGER NOT NULL DEFAULT 0, created REAL NOT NULL, finished REAL, checkpoint TEXT)''')
    if 'finished' not in {row[1] for row in db.execute('PRAGMA table_info(jobs)')}:
        # API, worker and dispatcher may open the legacy database simultaneously.
        with db:
            db.execute('BEGIN IMMEDIATE')
            if 'finished' not in {row[1] for row in db.execute('PRAGMA table_info(jobs)')}:
                db.execute('ALTER TABLE jobs ADD COLUMN finished REAL')
                db.execute('ALTER TABLE jobs ADD COLUMN checkpoint TEXT')
                db.execute("""UPDATE jobs SET finished=? WHERE state IN ('succeeded','failed','cancelled')""",
                           (time.time(),))
    db.execute('CREATE INDEX IF NOT EXISTS jobs_finished ON jobs(finished) WHERE finished IS NOT NULL')
    db.execute('CREATE TABLE IF NOT EXISTS expired_jobs (id TEXT PRIMARY KEY) WITHOUT ROWID')


@contextmanager
def connect():
    path = Path(os.environ.get('AI_JOBS_PATH', './data/ai-jobs.db'))
    path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path, timeout=5)
    db.row_factory = sqlite3.Row
    try:
        initialize(db)
        with db:
            yield db
    finally:
        db.close()


def expire_jobs(db):
    days = os.environ.get('AI_JOB_RETENTION_DAYS', '0').strip()
    if not days or days == '0':
        return
    if not (days.isascii() and days.isdecimal() and len(days) <= 6 and int(days) > 0):
        logger.warning('Invalid AI_JOB_RETENTION_DAYS, cleanup disabled')
        return
    # Drop the original request and result, retaining only IDs to reject paid replays.
    rows = db.execute("""DELETE FROM jobs WHERE id IN (
        SELECT id FROM jobs WHERE finished<=? AND state IN ('succeeded','failed','cancelled')
        ORDER BY finished LIMIT 100) RETURNING id""", (time.time() - int(days)*86400,)).fetchall()
    db.executemany('INSERT OR IGNORE INTO expired_jobs(id) VALUES(?)', rows)


def dispatch():
    with connect() as db:
        expire_jobs(db)
        rows = db.execute("SELECT id FROM jobs WHERE state='queued' OR (state='running' AND lease<?)", (time.time(),)).fetchall()
    for row in rows:
        execute.apply_async(args=[row['id']], expires=60)


def run_workflow(job_id, row):
    from .workflow import prepare, validate, workflow
    initial = {'payload': json.loads(row['payload'])}
    provider = os.environ.get('AI_PROVIDER', 'legacy')
    if row['checkpoint'] is not None:
        # Re-check current worker configuration before consuming a previous response.
        saved = json.loads(row['checkpoint'])
        if provider != saved['provider'] or prepare(initial)['payload']['model'] != saved['model']:
            raise ValueError('Worker model changed during recovery')
        return validate({**initial, 'choice': saved['choice']})['content']

    model = None
    for step in workflow.stream(initial, stream_mode='updates'):
        if 'prepare' in step:
            model = step['prepare']['payload']['model']
        choice = step.get('request_model', {}).get('choice')
        if choice is not None:
            # Keep only fields used by validate, never reasoning traces or request headers.
            checkpoint = json.dumps({'provider': provider, 'model': model, 'choice': {
                'finish_reason': choice.get('finish_reason'),
                'message': {'content': choice['message']['content']},
            }}, ensure_ascii=False)
            with connect() as db:
                saved = db.execute("""UPDATE jobs SET checkpoint=?
                    WHERE id=? AND state='running' AND attempt=?""", (checkpoint, job_id, row['attempt']))
                if not saved.rowcount:
                    return None
        if 'validate' in step:
            return step['validate']['content']
    raise ValueError('Missing validated output')


@app.task(name='tracinglight.execute', soft_time_limit=110, time_limit=120)
def execute(job_id):
    with connect() as db:
        row = db.execute('''UPDATE jobs SET state='running', lease=?, attempt=attempt+1
            WHERE id=? AND (state='queued' OR (state='running' AND lease<?))
            RETURNING payload,attempt,checkpoint''', (time.time()+150, job_id, time.time())).fetchone()
    if not row:
        return
    try:
        result = run_workflow(job_id, row)
        if result is None:
            return
        state, error = 'succeeded', None
    except Exception:
        # Never persist provider response bodies, secrets or student content in errors.
        result, state, error = None, 'failed', 'AI_EXECUTION_FAILED'
    with connect() as db:
        db.execute('''UPDATE jobs SET state=?,result=?,error=?,lease=0,finished=?,checkpoint=NULL
            WHERE id=? AND state='running' AND attempt=?''',
                   (state, result, error, time.time(), job_id, row['attempt']))


if __name__ == '__main__':
    while True:
        try:
            dispatch()
        except Exception as exc:
            logger.error('Queue dispatch failed (%s), retrying next cycle', type(exc).__name__)
        time.sleep(10)
