import BetterSqlite from 'better-sqlite3';
import { NodeSqlite } from './node-sqlite';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { classroomDDL, getCreateTableSQL } from './bootstrap-schema';
import * as schema from './shared/schema';
import * as relations from './shared/relations';

export function openNativeDatabase(filename: string, driver = process.env.TRACINGLIGHT_SQLITE_DRIVER) {
  const Database = driver === 'node' ? NodeSqlite : BetterSqlite;
  if (existsSync(filename)) {
    const probe = new Database(filename, { readonly: true, fileMustExist: true });
    try {
      if (probe.pragma('integrity_check', { simple: true }) !== 'ok') {
        throw new Error('SQLite integrity check failed; source was not migrated');
      }
      const violations = probe.pragma('foreign_key_check') as unknown[];
      if (violations.length) throw new Error(`SQLite has ${violations.length} foreign-key violations; repair a copy before switching`);
    } finally { probe.close(); }
  }
  mkdirSync(dirname(filename), { recursive: true });
  const client = new Database(filename, { timeout: 5000 });
  try {
    client.pragma('foreign_keys = ON');
    client.pragma('journal_mode = WAL');
    client.pragma('synchronous = FULL');
    const migrate = () => {
      const tables = client.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
      if (tables.length === 0) client.exec(getCreateTableSQL());
      for (const statement of classroomDDL) client.exec(statement);
      const additions = {
        model_usage: { cache_hit: 'INTEGER' },
        user: { ui_locale: 'TEXT' },
        answer: { returned: 'INTEGER DEFAULT 0', returned_at: 'TEXT', return_comment: 'TEXT', release_pending: 'INTEGER NOT NULL DEFAULT 0' },
        error_book: { next_review_at: 'TEXT', review_count: 'INTEGER DEFAULT 0' },
      };
      for (const [table, columns] of Object.entries(additions)) {
        const existing = new Set((client.pragma(`table_info(${table})`) as { name: string }[]).map(c => c.name));
        for (const [column, definition] of Object.entries(columns)) {
          if (!existing.has(column)) client.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
        }
      }
      client.exec(`CREATE TABLE IF NOT EXISTS grading_config (id INTEGER PRIMARY KEY AUTOINCREMENT, teacher_id INTEGER NOT NULL REFERENCES user(id), name TEXT NOT NULL, course_id INTEGER, question_type TEXT, scoring_criteria TEXT, deduction_rules TEXT, comment_style TEXT, grade_levels TEXT, is_active INTEGER DEFAULT 1, created_at TEXT DEFAULT (CURRENT_TIMESTAMP), updated_at TEXT)`);
      client.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
      client.prepare('INSERT OR IGNORE INTO schema_migrations(version) VALUES (?)').run(1);
    };
    const runMigration: (fn: () => void) => () => void = client.transaction.bind(client);
    runMigration(migrate)();
    return {
      db: drizzle(client as BetterSqlite.Database, { schema: { ...schema, ...relations } }),
      close: () => client.close(),
    };
  } catch (error) { client.close(); throw error; }
}
