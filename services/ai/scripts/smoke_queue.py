"""Verify real queue failure propagation without a provider credential or model cost."""
import json
import time
import urllib.request
from pathlib import Path
from uuid import uuid4

values = dict(line.split('=', 1) for line in Path('.env.ai.local').read_text().splitlines() if '=' in line)
headers = {'Authorization': 'Bearer '+values['AI_SERVICE_TOKEN'], 'Content-Type': 'application/json'}
endpoint = 'http://127.0.0.1:58081/jobs'
job = str(uuid4())
body = json.dumps({'id': job, 'messages': [{'role': 'user', 'content': 'synthetic queue smoke'}]}).encode()
with urllib.request.urlopen(urllib.request.Request(endpoint, data=body, headers=headers), timeout=5) as response:
    assert response.status == 200
deadline = time.monotonic()+40
while time.monotonic() < deadline:
    with urllib.request.urlopen(urllib.request.Request(endpoint+'/'+job, headers=headers), timeout=5) as response:
        state = json.load(response)
    if state['state'] == 'failed':
        assert state['error'] == 'AI_EXECUTION_FAILED'
        print('Real Redis/Celery dispatch and safe failure propagation passed; no model called.')
        break
    time.sleep(1)
else:
    raise SystemExit('Queue smoke did not complete within 40 seconds')
