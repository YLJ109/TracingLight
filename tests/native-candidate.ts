import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import BetterSqlite from 'better-sqlite3';
import { NodeSqlite } from '../src/storage/database/node-sqlite';
const Database = process.env.TRACINGLIGHT_SQLITE_DRIVER === 'node' ? NodeSqlite : BetterSqlite;
import { openNativeDatabase } from '../src/storage/database/native';
import { user, course, assignment, exam } from '../src/storage/database/shared/schema';

const source = process.argv[2];
if (!source) throw new Error('Pass a migration candidate, never the active database');
const copied = join(mkdtempSync(join(tmpdir(), 'tl-candidate-')), 'candidate.db');
copyFileSync(source, copied);
const inspect = new Database(copied, { readonly: true });
const expected = Object.fromEntries(['user', 'course', 'assignment', 'exam'].map(table => [
  table, (inspect.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n,
]));
inspect.close();
const opened = openNativeDatabase(copied);
try {
  for (const [name, table] of Object.entries({ user, course, assignment, exam })) {
    assert.equal(opened.db.select().from(table).all().length, expected[name]);
  }
} finally { opened.close(); }
const checked = new Database(copied, { readonly: true });
try {
  assert.equal(checked.pragma('integrity_check', { simple: true }), 'ok');
  assert.deepEqual(checked.pragma('foreign_key_check'), []);
  console.log(JSON.stringify({ candidateCompatible: true, coreTableCounts: expected }));
} finally { checked.close(); }
