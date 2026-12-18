import { initDb, closeDb, getSqlite } from './db';
import * as fs from 'node:fs';
import * as path from 'node:path';

export async function initialize(target: string, populate: () => void | Promise<void>, ifMissing = false) {
  target = path.resolve(target);
  if (fs.existsSync(target)) {
    const info = fs.statSync(target);
    if (ifMissing && info.isFile() && info.size > 0) {
      console.log('保留已有数据库，跳过初始化');
      return;
    }
    throw new Error('拒绝覆盖已有路径，请指定新的数据库文件名');
  }
  if (['-wal', '-shm', '-journal'].some(ext => fs.existsSync(target + ext))) {
    throw new Error('发现 SQLite 恢复文件，停止初始化');
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const dir = fs.mkdtempSync(path.join(path.dirname(target), '.seed-'));
  const previous = { path: process.env.DATABASE_PATH, driver: process.env.TRACINGLIGHT_SQLITE_DRIVER };
  const staged = path.join(dir, 'seed.db');
  process.env.DATABASE_PATH = staged;
  process.env.TRACINGLIGHT_SQLITE_DRIVER = 'sqljs';
  try {
    try {
      await initDb();
      await populate();
      const sql = getSqlite();
      if (sql.exec('PRAGMA integrity_check')[0]?.values[0][0] !== 'ok' ||
          sql.exec('PRAGMA foreign_key_check').length) throw new Error('新库完整性检查失败');
    } finally {
      closeDb();
    }
    // Exclusive copy also works on Windows volumes that prohibit hard links.
    fs.copyFileSync(staged, target, fs.constants.COPYFILE_EXCL);
    console.log('初始化完成', target);
  } finally {
    if (previous.path === undefined) delete process.env.DATABASE_PATH;
    else process.env.DATABASE_PATH = previous.path;
    if (previous.driver === undefined) delete process.env.TRACINGLIGHT_SQLITE_DRIVER;
    else process.env.TRACINGLIGHT_SQLITE_DRIVER = previous.driver;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
