import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import BetterSqlite from 'better-sqlite3';
import { NodeSqlite } from '../src/storage/database/node-sqlite';
const Database = process.env.TRACINGLIGHT_SQLITE_DRIVER === 'node' ? NodeSqlite : BetterSqlite;
import { openNativeDatabase } from '../src/storage/database/native';
import { school } from '../src/storage/database/shared/schema';

const filename = () => join(mkdtempSync(join(tmpdir(), 'tl-native-')), 'test.db');

test('committed rows are visible to a second connection without saveDb', () => {
  const path = filename();
  const first = openNativeDatabase(path);
  first.db.insert(school).values({ name: 'Durable school' }).run();
  const second = new Database(path, { readonly: true });
  try {
    assert.equal(second.prepare('SELECT count(*) AS count FROM school').get().count, 1);
    assert.equal(second.pragma('journal_mode', { simple: true }), 'wal');
  } finally { second.close(); first.close(); }
  const reopened = openNativeDatabase(path);
  try { assert.equal(reopened.db.select().from(school).all().length, 1); }
  finally { reopened.close(); }
});

test('failed transaction rolls back all writes', () => {
  const opened = openNativeDatabase(filename());
  try {
    assert.throws(() => opened.db.transaction(tx => {
      tx.insert(school).values({ name: 'Must roll back' }).run();
      throw new Error('synthetic failure');
    }), /synthetic failure/);
    assert.equal(opened.db.select().from(school).all().length, 0);
  } finally { opened.close(); }
});

test('committed rows survive worker termination without graceful close', () => {
  const path = filename();
  openNativeDatabase(path).close();
  const child = spawnSync(process.execPath, ['-e', `
    const Database = process.env.TRACINGLIGHT_SQLITE_DRIVER === 'node' ? require('node:sqlite').DatabaseSync : require('better-sqlite3');
    const db = new Database(process.argv[1]);
    db.exec('PRAGMA synchronous = FULL');
    db.prepare('INSERT INTO school(name) VALUES (?)').run('Crash durable');
    process.kill(process.pid, 'SIGKILL');
  `, path]);
  assert.ifError(child.error);
  if (process.platform === 'win32') assert.notEqual(child.status, 0);
  else assert.equal(child.signal, 'SIGKILL');
  const reopened = openNativeDatabase(path);
  try { assert.equal(reopened.db.select().from(school).all()[0].name, 'Crash durable'); }
  finally { reopened.close(); }
});

test('existing orphan records block migration without modifying the source', () => {
  const path = filename();
  const raw = new Database(path);
  raw.exec('PRAGMA foreign_keys=OFF; CREATE TABLE parent(id INTEGER PRIMARY KEY); CREATE TABLE child(parent_id INTEGER REFERENCES parent(id)); INSERT INTO child VALUES(100)');
  raw.close();
  const before = readFileSync(path);
  assert.throws(() => openNativeDatabase(path), /foreign-key violations/);
  assert.deepEqual(readFileSync(path), before);
});

test('nested rollback and unique constraints preserve outer transaction', () => {
  const opened = openNativeDatabase(filename());
  try {
    opened.db.transaction(tx => {
      tx.insert(school).values({ id: 1, name: 'Keep' }).run();
      assert.throws(() => tx.transaction(inner => {
        inner.insert(school).values({ id: 2, name: 'Discard' }).run();
        inner.insert(school).values({ id: 1, name: 'Duplicate' }).run();
      }));
    });
    assert.deepEqual(opened.db.select({ name: school.name }).from(school).all(), [{ name: 'Keep' }]);
  } finally { opened.close(); }
});
