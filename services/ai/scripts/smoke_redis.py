"""Isolated Redis + Celery smoke. Run with .venv/Scripts/python.exe -B services/ai/scripts/smoke_redis.py."""
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from threading import Event
from unittest.mock import patch
from uuid import uuid4

import redis


def require(condition, reason):
    if not condition:
        raise RuntimeError(reason)


def exercise(folder, broker, client):
    # Set all endpoints before importing the application. Do not inherit a deployment broker.
    for key in list(os.environ):
        if key.startswith('CELERY_') or key == 'TEST_BROKER':
            del os.environ[key]
    os.environ.update(REDIS_URL=broker, AI_JOBS_PATH=str(folder / 'jobs.db'),
                      AI_PROVIDER='legacy', ZHIPU_API_KEY='synthetic', DEEPSEEK_API_KEY='',
                      ZHIPU_BASE_URL='http://127.0.0.1:1')
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'src'))
    from celery.contrib.testing.worker import TestWorkController, start_worker
    from celery.signals import task_postrun
    from tracinglight_ai.api import Submission, cancel, status, submit
    from tracinglight_ai.runtime import app, connect, dispatch, execute

    require(app.conf.broker_url == broker, 'unexpected Celery broker')
    # No pidbox control commands are needed. Its expiring exchange uses ZADD GT
    # with newer Kombu, which the Windows Redis 3 port does not support.
    app.conf.worker_enable_remote_control = False

    class BoundedWorker(TestWorkController):
        def ensure_started(self):
            require(self._on_started.wait(10), 'worker startup failed')

    jobs = [Submission(id=uuid4(), messages=[{'role': 'user', 'content': 'synthetic'}]) for _ in range(2)]
    for job in jobs:
        submit(job)
    recovered, cancelled = (job.id for job in jobs)
    with connect() as db:
        db.execute("UPDATE jobs SET state='running', lease=1, attempt=1 WHERE id=?", (str(recovered),))
    dispatch()
    dispatch()
    queue = app.conf.task_default_queue
    require(client.llen(queue) == 4, 'expected two deliveries per job')
    cancel(cancelled)

    deliveries = []
    drained = Event()

    @task_postrun.connect(weak=False)
    def completed(sender, args, **kwargs):
        if sender.name == execute.name:
            deliveries.append(args[0])
            if len(deliveries) == 4:
                drained.set()

    reply = {'message': {'content': 'ok'}, 'finish_reason': 'stop'}
    try:
        with patch('tracinglight_ai.workflow.call_provider', return_value=reply) as provider:
            with start_worker(app, pool='solo', perform_ping_check=False, shutdown_timeout=12,
                              WorkController=BoundedWorker):
                require(drained.wait(10), 'worker failed to consume all deliveries')
            require(provider.call_count == 1, 'expected exactly one synthetic invocation')
    finally:
        task_postrun.disconnect(completed)
        app.close()
    require(deliveries.count(str(recovered)) == deliveries.count(str(cancelled)) == 2, 'delivery mismatch')
    require(status(recovered)['result'] == 'ok' and status(recovered)['state'] == 'succeeded', 'recovery failed')
    require(status(cancelled)['state'] == 'cancelled', 'cancelled job changed state')
    with connect() as db:
        attempts = dict(db.execute('SELECT id, attempt FROM jobs'))
    require(attempts == {str(recovered): 2, str(cancelled): 0}, 'incorrect job claim count')


def main():
    executable = shutil.which('redis-server')
    require(executable, 'redis-server must be installed locally')
    with tempfile.TemporaryDirectory(prefix='tl-redis-') as tmp:
        folder = Path(tmp)
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0))
            port = sock.getsockname()[1]
        config = folder / 'redis.conf'
        config.write_text(f'bind 127.0.0.1\nport {port}\nsave ""\nappendonly no\n', encoding='ascii')
        server = subprocess.Popen([executable, config.name], cwd=folder, stdout=subprocess.DEVNULL,
                                  stderr=subprocess.DEVNULL, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        try:
            deadline = time.monotonic() + 6
            with redis.Redis(host='127.0.0.1', port=port, socket_timeout=1, protocol=2) as client:
                while True:
                    require(server.poll() is None, 'private redis-server exited at startup')
                    try:
                        pid = client.info('server')['process_id']
                        break
                    except redis.ConnectionError:
                        require(time.monotonic() < deadline, 'private redis-server not ready')
                        time.sleep(0.1)
                require(pid == server.pid, 'wrong Redis process')
                exercise(folder, f'redis://127.0.0.1:{port}/0', client)
        finally:
            if server.poll() is None:
                server.terminate()
            try:
                server.wait(timeout=4)
            except subprocess.TimeoutExpired:
                server.kill()
                server.wait()
    print('Redis + Celery OK: four deliveries, expired lease recovered, one cancelled, one synthetic call.')


if __name__ == '__main__':
    main()
