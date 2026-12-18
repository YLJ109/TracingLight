// Narrow synchronous surface used by Drizzle's better-sqlite3 session.
// Load lazily so the default sql.js path also runs on earlier Node releases.
interface Statement {
  setReturnArrays(enabled: boolean): void;
  run(...params: unknown[]): { changes: number; lastInsertRowid: number | bigint };
  get(...params: unknown[]): Record<string, unknown> | undefined;
  all(...params: unknown[]): Record<string, unknown>[];
}

interface Connection {
  exec(sql: string): void;
  prepare(sql: string): Statement;
  close(): void;
}

export class NodeSqlite {
  private readonly db: Connection;

  constructor(path: string, options: { readonly?: boolean; timeout?: number; fileMustExist?: boolean } = {}) {
    const sqlite = process.getBuiltinModule('node:sqlite') as unknown as {
      DatabaseSync: new (name: string, options: { readOnly: boolean }) => Connection;
    } | undefined;
    if (!sqlite || Number(process.versions.node.split('.')[0]) < 24) {
      throw new Error('The node SQLite driver requires Node.js 24+');
    }
    const timeout = options.timeout ?? 5000;
    if (!Number.isSafeInteger(timeout) || timeout < 0) throw new RangeError('Invalid busy timeout');
    this.db = new sqlite.DatabaseSync(path, { readOnly: !!options.readonly });
    this.db.exec('PRAGMA busy_timeout = ' + timeout);
  }

  close() { this.db.close(); }
  exec(sql: string) { this.db.exec(sql); }

  pragma(sql: string, options?: { simple?: boolean }) {
    const rows = this.db.prepare('PRAGMA ' + sql).all();
    return options?.simple ? Object.values(rows[0] ?? {})[0] : rows;
  }

  prepare(sql: string) {
    const stmt = this.db.prepare(sql);
    return {
      run: stmt.run.bind(stmt),
      get: stmt.get.bind(stmt),
      all: stmt.all.bind(stmt),
      raw() {
        stmt.setReturnArrays(true);
        return stmt;
      },
    };
  }

  transaction<T, A extends unknown[]>(fn: (...args: A) => T) {
    const wrap = (mode: 'DEFERRED' | 'IMMEDIATE' | 'EXCLUSIVE') => (...args: A) => {
      this.db.exec('BEGIN ' + mode);
      try {
        const value = fn(...args);
        if (value instanceof Promise) throw new TypeError('SQLite transactions must be synchronous');
        this.db.exec('COMMIT');
        return value;
      } catch (error) {
        this.db.exec('ROLLBACK');
        throw error;
      }
    };
    const deferred = wrap('DEFERRED');
    return Object.assign(deferred, { deferred, immediate: wrap('IMMEDIATE'), exclusive: wrap('EXCLUSIVE') });
  }
}
