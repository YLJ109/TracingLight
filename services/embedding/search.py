"""Local CPU inference. The caller supplies only authorized passages via stdin."""
import hashlib
import json
from pathlib import Path
import platform
import sqlite3
import sys
import time

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer


def main():
    model_dir = Path(sys.argv[1])
    cache = Path(sys.argv[2])
    data = json.load(sys.stdin)
    model = model_dir / 'onnx' / 'model_quint8_avx2.onnx'
    arm_model = model_dir / 'onnx' / 'model_qint8_arm64.onnx'
    if platform.machine().lower() in {'arm64', 'aarch64'} and arm_model.is_file():
        model = arm_model
    tokenizer = model_dir / 'tokenizer.json'
    version = repr([(str(p), p.stat().st_size, p.stat().st_mtime_ns) for p in (model, tokenizer)])
    tok = Tokenizer.from_file(str(tokenizer))
    tok.enable_truncation(max_length=128, stride=24)
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 2
    opts.inter_op_num_threads = 1
    session = ort.InferenceSession(str(model), opts, providers=['CPUExecutionProvider'])

    def encode(batch):
        width = max(len(ids) for ids in batch)
        tokens = np.ones((len(batch), width), dtype=np.int64)
        mask = np.zeros_like(tokens)
        for i, ids in enumerate(batch):
            tokens[i, :len(ids)] = ids
            mask[i, :len(ids)] = 1
        hidden = session.run(['last_hidden_state'], {
            'input_ids': tokens, 'attention_mask': mask, 'token_type_ids': np.zeros_like(tokens)
        })[0]
        vectors = (hidden * mask[:, :, None]).sum(axis=1) / mask.sum(axis=1, keepdims=True)
        norms = np.linalg.norm(vectors, axis=1, keepdims=True)
        if vectors.shape[1] != 384 or not np.isfinite(norms).all() or (norms <= 0).any():
            raise ValueError('Invalid embedding')
        return (vectors / norms).astype(np.float32)

    query = encode([tok.encode(data['query']).ids])[0]
    cache.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(cache, timeout=2)
    db.execute('CREATE TABLE IF NOT EXISTS vectors (key TEXT PRIMARY KEY, embedding BLOB, created INTEGER)')
    missing, passages, vectors = {}, [], {}
    for index, doc in enumerate(data['documents']):
        prefix = doc['title'][:80] + ' '
        encoding = tok.encode(prefix + doc['text'])
        for part in [encoding, *encoding.overflowing]:
            key = hashlib.sha256((version + repr(part.ids)).encode()).hexdigest()
            offset = max(0, part.offsets[1][0] - len(prefix))
            passages.append((index, offset, key))
            if key in vectors or key in missing:
                continue
            row = db.execute('SELECT embedding FROM vectors WHERE key=?', (key,)).fetchone()
            if row and len(row[0]) == 384 * 4:
                vectors[key] = np.frombuffer(row[0], dtype=np.float32)
            else:
                missing[key] = part.ids

    keys = list(missing)
    for start in range(0, len(keys), 8):
        group = keys[start:start + 8]
        rows = encode([missing[k] for k in group])
        with db:
            for key, vector in zip(group, rows):
                vectors[key] = vector
                db.execute('INSERT OR REPLACE INTO vectors VALUES(?,?,?)',
                           (key, vector.tobytes(), int(time.time())))
    if keys:
        with db:
            db.execute('DELETE FROM vectors WHERE rowid IN (SELECT rowid FROM vectors ORDER BY created DESC, rowid DESC LIMIT -1 OFFSET 20000)')
    db.close()
    best = {}
    for index, offset, key in passages:
        score = float(query @ vectors[key])
        if score > best.get(index, {}).get('score', -1):
            best[index] = dict(index=index, offset=offset, score=score)
    hits = sorted(best.values(), key=lambda r: -r['score'])[:10]
    print(json.dumps(dict(hits=hits, indexed=len(keys), dimensions=384), allow_nan=False))


if __name__ == '__main__':
    main()
