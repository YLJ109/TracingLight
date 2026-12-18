import path from 'node:path';
import { parseArgs } from 'node:util';
import { getTableName, isTable } from 'drizzle-orm';
import { hashPassword } from '../../lib/password';
import { getDb, getSqlite, schema } from './db';
import { initialize } from './initialize';

const usage = '用法：pnpm db:empty [新库路径] [--admin]，默认创建 data/empty.db';

function options() {
  try {
    const { values, positionals, tokens } = parseArgs({
      options: { admin: { type: 'boolean' }, output: { type: 'string' } },
      allowPositionals: true,
      tokens: true,
    });
    const paths = values.output === undefined ? positionals : [...positionals, values.output];
    if (paths.length > 1 || paths.some(p => !p.trim() || p.startsWith('-')) ||
        tokens.filter(t => t.kind === 'option').length !== Object.keys(values).length) {
      throw new Error(usage);
    }
    return { target: path.resolve(paths[0] ?? 'data/empty.db'), admin: values.admin };
  } catch {
    throw new Error(usage);
  }
}

function firstAdmin() {
  const username = process.env.TL_ADMIN_USERNAME?.trim();
  const password = process.env.TL_ADMIN_PASSWORD;
  const name = process.env.TL_ADMIN_NAME?.trim() || username;
  delete process.env.TL_ADMIN_PASSWORD;
  if (!username || !password || !name) {
    throw new Error('--admin 需要设置 TL_ADMIN_USERNAME 和 TL_ADMIN_PASSWORD，可选 TL_ADMIN_NAME。');
  }
  if (username.length > 64 || name.length > 80 || /[\r\n]/.test(username + name)) {
    throw new Error('账号最多 64 个字符，姓名最多 80 个字符，均不得含换行符。');
  }
  if (password.trim() !== password || /[\r\n]/.test(password) ||
      Array.from(password).length < 8 || Buffer.byteLength(password) > 72) {
    throw new Error('密码至少 8 个字符，最多 72 个 UTF-8 字节，不得含换行符或首尾空白。');
  }
  return { username, real_name: name, password: hashPassword(password), role: 'admin', is_active: true };
}

function verifySchema() {
  const sql = getSqlite();
  const tables = sql.exec("SELECT name FROM sqlite_master WHERE type='table'")[0]?.values ?? [];
  const names = new Set(tables.map(row => String(row[0])));
  for (const table of Object.values(schema)) {
    if (isTable(table) && !names.has(getTableName(table))) {
      throw new Error('空库缺少数据表 ' + getTableName(table));
    }
  }
  for (const name of names) {
    if (sql.exec('SELECT 1 FROM "' + name.replaceAll('"', '""') + '" LIMIT 1').length) {
      throw new Error('空库中存在初始记录，请检查建表脚本。');
    }
  }
}

async function main() {
  const { target, admin } = options();
  if (['data/tracinglight.db', process.env.DATABASE_PATH].some(file => file && !path.relative(file, target))) {
    throw new Error('请指定独立的新库路径，不能使用项目活动库路径。');
  }
  const account = admin ? firstAdmin() : null;
  await initialize(target, () => {
    verifySchema();
    if (account) getDb().insert(schema.user).values(account).run();
  });
  console.log(account ? '已创建首个管理员，可使用个人账号登录。' : '已创建空库，全部表均无记录。');
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : '空库初始化失败');
  process.exitCode = 1;
});
