import hmac
import json
import os
import time
from typing import Literal
from uuid import UUID

from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

from .runtime import connect

api = FastAPI(title='TracingLight internal AI', docs_url=None, redoc_url=None)


def authenticate(authorization: str = Header(default='')):
    secret = os.environ.get('AI_SERVICE_TOKEN', '')
    if len(secret) < 32 or not hmac.compare_digest(authorization, 'Bearer '+secret):
        raise HTTPException(401, 'Unauthorized')


class Message(BaseModel):
    role: str = Field(pattern='^(system|user|assistant)$')
    content: str = Field(max_length=200000)


class Submission(BaseModel):
    id: UUID
    provider: Literal['deepseek', 'legacy'] | None = None
    model: str | None = Field(default=None, min_length=1, max_length=128)
    messages: list[Message] = Field(min_length=1, max_length=20)
    temperature: float = Field(default=0.3, ge=0, le=2)
    max_tokens: int = Field(default=4096, ge=1, le=16000)


@api.get('/health')
def health():
    return {'status': 'alive'}


@api.post('/jobs', dependencies=[Depends(authenticate)])
def submit(item: Submission):
    payload = item.model_dump(mode='json', exclude={'id'}, exclude_none=True)
    encoded = json.dumps(payload, sort_keys=True, ensure_ascii=False)
    with connect() as db:
        db.execute('BEGIN IMMEDIATE')
        if db.execute('SELECT 1 FROM expired_jobs WHERE id=?', (str(item.id),)).fetchone():
            raise HTTPException(410, 'Job expired, submit a new ID for an explicit retry')
        db.execute('INSERT OR IGNORE INTO jobs(id,payload,created) VALUES(?,?,?)', (str(item.id), encoded, time.time()))
        saved = db.execute('SELECT payload FROM jobs WHERE id=?', (str(item.id),)).fetchone()
        if saved['payload'] != encoded:
            raise HTTPException(409, 'Job ID already belongs to another input')
    return {'id': str(item.id)}


@api.get('/jobs/{job_id}', dependencies=[Depends(authenticate)])
def status(job_id: UUID):
    with connect() as db:
        row = db.execute('SELECT state,result,error FROM jobs WHERE id=?', (str(job_id),)).fetchone()
    if not row:
        raise HTTPException(404, 'Job not found')
    return dict(row)


@api.delete('/jobs/{job_id}', dependencies=[Depends(authenticate)])
def cancel(job_id: UUID):
    with connect() as db:
        db.execute("""UPDATE jobs SET state='cancelled', finished=?, checkpoint=NULL, lease=0
                      WHERE id=? AND state IN ('queued','running')""", (time.time(), str(job_id)))
    return {'id': str(job_id), 'cancel_requested': True}
