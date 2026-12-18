/**
 * 数据库客户端 - SQLite via sql.js + Drizzle ORM
 * 使用 globalThis 共享实例，避免 tsup 和 Next.js 模块隔离问题
 */
import { classroomDDL, getCreateTableSQL } from './bootstrap-schema';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';
import initSqlJs, { Database as SqlJsDatabase } from 'sql.js';
import { drizzle } from 'drizzle-orm/sql-js';
import * as schema from './shared/schema';
import * as relations from './shared/relations';
import * as fs from 'fs';
import * as path from 'path';

// 全局共享状态（tsup bundle 和 .next chunks 共享同一个实例）
const g = globalThis as unknown as {
  __TL_DB?: BaseSQLiteDatabase<'sync', unknown, typeof schema & typeof relations>;
  __TL_SQLJS?: SqlJsDatabase;
  __TL_INIT_PROMISE?: Promise<BaseSQLiteDatabase<'sync', unknown, typeof schema & typeof relations>>;
  __TL_SAVE_INTERVAL?: NodeJS.Timeout;
  __TL_NATIVE_CLOSE?: () => void;
  __TL_REMOVE_HOOKS?: () => void;
  __TL_SQLJS_PATH?: string;
};

function getDbPath(): string {
  return process.env.DATABASE_PATH || path.resolve(process.cwd(), 'data', 'tracinglight.db');
}

function saveToDisk(silent = false) {
  if (g.__TL_NATIVE_CLOSE) return;
  if (g.__TL_SQLJS) {
    const dbPath = g.__TL_SQLJS_PATH!;
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const data = g.__TL_SQLJS.export();
    // sql.js reopens the connection on export and resets connection pragmas.
    g.__TL_SQLJS.run('PRAGMA foreign_keys = ON');
    const temp = dbPath + '.' + process.pid + '.tmp';
    try {
      fs.writeFileSync(temp, data, { flush: true });
      fs.renameSync(temp, dbPath);
    } finally {
      fs.rmSync(temp, { force: true });
    }
    if (!silent) console.log(`  DB saved (${(data.length / 1024).toFixed(0)}KB) to ${dbPath}`);
  } else if (!silent) {
    console.log('  DB save skipped: no SQLJS instance');
  }
}

export function isDbReady(): boolean {
  const g = globalThis as unknown as { __TL_DB?: unknown; __TL_INIT_PROMISE?: Promise<unknown> };
  return !!g.__TL_DB;
}

export function getDb() {
  if (!g.__TL_DB) throw new Error('Database not initialized. Call initDb() first.');
  return g.__TL_DB;
}

export async function initDb(): Promise<BaseSQLiteDatabase<'sync', unknown, typeof schema & typeof relations>> {
  if (g.__TL_DB) return g.__TL_DB;
  if (g.__TL_INIT_PROMISE) return g.__TL_INIT_PROMISE;

  const driver = process.env.TRACINGLIGHT_SQLITE_DRIVER || 'sqljs';
  if (!['sqljs', 'native', 'node'].includes(driver)) throw new Error('Unknown TRACINGLIGHT_SQLITE_DRIVER');
  if (driver !== 'sqljs') {
    g.__TL_INIT_PROMISE = import('./native').then(({ openNativeDatabase }) => {
      const opened = openNativeDatabase(getDbPath(), driver);
      g.__TL_NATIVE_CLOSE = opened.close;
      g.__TL_DB = opened.db;
      return opened.db;
    }).catch(error => { g.__TL_INIT_PROMISE = undefined; throw error; });
    return g.__TL_INIT_PROMISE;
  }
  g.__TL_INIT_PROMISE = (async () => {
    // Resolve the binary through Node without asking the web bundler to import WASM.
    const wasmPath = path.resolve(process.cwd(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm');
    const SQL = await initSqlJs({ locateFile: () => wasmPath });
    const dbPath = getDbPath();
    if (fs.existsSync(`${dbPath}-wal`)) {
      throw new Error('SQLite WAL is present; stop native writers and checkpoint before using sqljs');
    }
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

    const isNew = !fs.existsSync(dbPath);
    g.__TL_SQLJS_PATH = path.resolve(dbPath);

    if (!isNew) {
      g.__TL_SQLJS = new SQL.Database(new Uint8Array(fs.readFileSync(dbPath)));
    } else {
      g.__TL_SQLJS = new SQL.Database();
    }

    g.__TL_SQLJS.run('PRAGMA foreign_keys = ON');

    if (isNew) {
      const stmts = getCreateTableSQL()
        .split(';')
        .map(s => s.replace(/\n/g, ' ').replace(/\s+/g, ' ').trim())
        .filter(s => s.length > 0 && !s.startsWith('--'));
      for (const stmt of stmts) {
        try { g.__TL_SQLJS.run(stmt + ';'); } catch (e: any) {
          if (!e.message?.includes('already exists')) console.warn('SQL:', (e.message || '').slice(0, 80));
        }
      }
      console.log(`  Tables created (${stmts.length} statements)`);
    }

    // 轻量列迁移：旧库缺新列时 ALTER 补齐（已存在则忽略）
    for (const statement of classroomDDL) g.__TL_SQLJS.run(statement);
    if (!g.__TL_SQLJS.exec("SELECT 1 FROM pragma_table_info('model_usage') WHERE name='cache_hit'").length) {
      g.__TL_SQLJS.run('ALTER TABLE model_usage ADD COLUMN cache_hit INTEGER');
    }
    const MIGRATIONS = [
      'ALTER TABLE user ADD COLUMN ui_locale TEXT',
      'ALTER TABLE answer ADD COLUMN returned INTEGER DEFAULT 0',
      'ALTER TABLE answer ADD COLUMN returned_at TEXT',
      'ALTER TABLE answer ADD COLUMN return_comment TEXT',
      'ALTER TABLE answer ADD COLUMN release_pending INTEGER NOT NULL DEFAULT 0',
      'ALTER TABLE error_book ADD COLUMN next_review_at TEXT',
      'ALTER TABLE error_book ADD COLUMN review_count INTEGER DEFAULT 0',
      `CREATE TABLE IF NOT EXISTS grading_config (id INTEGER PRIMARY KEY AUTOINCREMENT, teacher_id INTEGER NOT NULL REFERENCES user(id), name TEXT NOT NULL, course_id INTEGER, question_type TEXT, scoring_criteria TEXT, deduction_rules TEXT, comment_style TEXT, grade_levels TEXT, is_active INTEGER DEFAULT 1, created_at TEXT DEFAULT (CURRENT_TIMESTAMP), updated_at TEXT)`,
    ];
    for (const stmt of MIGRATIONS) {
      try { g.__TL_SQLJS.run(stmt); } catch { /* 列已存在 */ }
    }

    g.__TL_DB = drizzle(g.__TL_SQLJS, { schema: { ...schema, ...relations } });
    if (isNew) saveToDisk();

    // 进程退出时自动保存（Ctrl+C / 正常关闭）
    const doSave = () => { try { saveToDisk(); } catch {} };
    process.on('exit', doSave);
    const shutdown = () => process.exit();
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
    g.__TL_REMOVE_HOOKS = () => {
      process.off('exit', doSave);
      process.off('SIGINT', shutdown);
      process.off('SIGTERM', shutdown);
    };

    // 定时自动持久化兜底：运行时写操作（提交/批改/改错题等）不再依赖进程退出才落盘，
    // 每 30 秒静默保存一次，强杀/崩溃时最多丢 30 秒数据
    if (!g.__TL_SAVE_INTERVAL) {
      g.__TL_SAVE_INTERVAL = setInterval(() => {
        try { saveToDisk(true); } catch {}
      }, 30 * 1000);
      g.__TL_SAVE_INTERVAL.unref?.();
    }

    return g.__TL_DB!;
  })().catch(error => {
    g.__TL_SQLJS?.close();
    g.__TL_SQLJS = undefined;
    g.__TL_SQLJS_PATH = undefined;
    g.__TL_DB = undefined;
    g.__TL_INIT_PROMISE = undefined;
    throw error;
  });

  return g.__TL_INIT_PROMISE;
}

export function closeDb() {
  if (g.__TL_SQLJS) saveToDisk();
  g.__TL_REMOVE_HOOKS?.();
  g.__TL_REMOVE_HOOKS = undefined;
  g.__TL_NATIVE_CLOSE?.();
  g.__TL_NATIVE_CLOSE = undefined;
  if (g.__TL_SAVE_INTERVAL) clearInterval(g.__TL_SAVE_INTERVAL);
  g.__TL_SAVE_INTERVAL = undefined;
  if (g.__TL_SQLJS) {
    g.__TL_SQLJS.close();
    g.__TL_SQLJS_PATH = undefined;
  }
  g.__TL_SQLJS = undefined;
  g.__TL_DB = undefined;
  g.__TL_INIT_PROMISE = undefined;
}

export function saveDb() { saveToDisk(); }

export function getSqlite(): SqlJsDatabase {
  if (!g.__TL_SQLJS) throw new Error('Database not initialized');
  return g.__TL_SQLJS;
}

export { schema };
