import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

import httpx
from fastapi.testclient import TestClient

from tracinglight_ai.api import api
from tracinglight_ai.runtime import connect, execute


class RuntimeTest(unittest.TestCase):
    def test_durable_submission_execution_and_cancellation(self):
        with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ, {
            'AI_JOBS_PATH': str(Path(folder)/'jobs.db'),
            'AI_SERVICE_TOKEN': 'test-token-'+'x'*32, 'ZHIPU_API_KEY': 'synthetic',
        }):
            client = TestClient(api)
            headers = {'Authorization': 'Bearer '+os.environ['AI_SERVICE_TOKEN']}
            item = {'id': str(uuid4()), 'messages': [{'role': 'user', 'content': 'synthetic input'}]}
            self.assertEqual(client.post('/jobs', json=item).status_code, 401)
            self.assertEqual(client.post('/jobs', json=item, headers=headers).status_code, 200)
            self.assertEqual(client.post('/jobs', json=item, headers=headers).status_code, 200)
            conflict = {**item, 'messages': [{'role': 'user', 'content': 'another input'}]}
            self.assertEqual(client.post('/jobs', json=conflict, headers=headers).status_code, 409)
            calls = []

            def provider(_client, url, **kwargs):
                calls.append(url)
                return httpx.Response(200, json={'choices': [{'finish_reason': 'stop', 'message': {'content': '{"score":8}'}}]}, request=httpx.Request('POST', url))

            with patch.object(httpx.Client, 'post', provider):
                execute.run(item['id'])
                execute.run(item['id'])
            self.assertEqual(len(calls), 1)
            state = client.get('/jobs/'+item['id'], headers=headers).json()
            self.assertEqual(state['state'], 'succeeded')
            self.assertEqual(state['result'], '{"score":8}')
            cancelled = {**item, 'id': str(uuid4())}
            client.post('/jobs', json=cancelled, headers=headers)
            client.delete('/jobs/'+cancelled['id'], headers=headers)
            execute.run(cancelled['id'])
            with connect() as db:
                self.assertEqual(db.execute('SELECT state FROM jobs WHERE id=?', (cancelled['id'],)).fetchone()['state'], 'cancelled')


if __name__ == '__main__':
    unittest.main()
