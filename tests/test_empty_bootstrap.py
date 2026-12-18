"""Exercise the command and the real login handler with isolated, short-lived databases."""
import os
import secrets
import shutil
import sqlite3
import subprocess
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ENTRY = 'src/storage/database/empty.ts'
COMMAND = ['node', '--import', 'tsx', ENTRY]
LOGIN = r'''
const assert = require('node:assert/strict');
const { NextRequest } = require('next/server');
const { initDb, closeDb } = require('./src/storage/database/db.ts');
const { POST } = require('./src/app/api/auth/login/route.ts');
const { requireAuthWithStatus } = require('./src/lib/server-auth.ts');
(async () => {
  const username = process.env.TL_ADMIN_USERNAME;
  const password = process.env.TL_ADMIN_PASSWORD;
  await initDb();
  try {
    const response = await POST(new NextRequest('http://localhost/api/auth/login', {
      method: 'POST', headers: {'Content-Type':'application/json'},
      body: JSON.stringify({username, password})
    }));
    assert.equal(response.status, 200);
    const cookie = response.cookies.get('tracinglight_token');
    assert.ok(cookie && cookie.httpOnly);
    const request = new NextRequest('http://localhost/api/admin/users', {
      headers: {cookie: cookie.name + '=' + cookie.value}
    });
    const {user} = await requireAuthWithStatus(request, 'admin');
    assert.ok(user && user.username === username && user.role === 'admin');
  } finally {
    closeDb();
  }
})().catch(() => { process.exitCode = 1; });
'''


class EmptyBootstrap(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(prefix='tl-empty-')
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.active = self.root / 'configured.db'
        self.active.write_bytes(b'untouched')
        self.env = {k: v for k, v in os.environ.items()
                    if not k.startswith('TL_ADMIN_') and k != 'JWT_SECRET'}
        self.env.update(DATABASE_PATH=str(self.active), TRACINGLIGHT_SQLITE_DRIVER='sqljs')
        self.output = self.root / 'new folder' / 'new file.db'

    def run_cli(self, *args, command=COMMAND, cwd=ROOT, success=True, **overrides):
        env = {**self.env, **overrides}
        result = subprocess.run([*command, *map(str, args)], cwd=cwd, env=env,
                                timeout=60, capture_output=True)
        log = result.stdout + result.stderr
        if env.get('TL_ADMIN_PASSWORD'):
            self.assertFalse(env['TL_ADMIN_PASSWORD'].encode() in log)
        self.assertEqual(result.returncode == 0, success,
                         'Unexpected initialization exit code ' + str(result.returncode))
        self.assertEqual(self.active.read_bytes(), b'untouched')
        self.assertFalse(list(self.root.rglob('.seed-*')))

    def assert_database(self, path, admin=False):
        self.assertTrue(path.is_file())
        with closing(sqlite3.connect(path.as_uri()+'?mode=ro', uri=True)) as db:
            self.assertEqual(db.execute('PRAGMA integrity_check').fetchall(), [('ok',)])
            self.assertEqual(db.execute('PRAGMA foreign_key_check').fetchall(), [])
            tables = {name for name, in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            self.assertTrue({'user', 'course', 'assignment', 'exam', 'error_book',
                             'course_member', 'classroom_activity', 'audit_log'} <= tables)
            for table in tables:
                if admin and table in {'user', 'sqlite_sequence'}:
                    continue
                self.assertEqual(db.execute(f'SELECT count(*) FROM "{table}"').fetchone(), (0,), table)
            if admin:
                self.assertEqual(db.execute('SELECT role,is_active,class_id FROM user').fetchall(),
                                 [('admin', 1, None)])
                self.assertTrue(db.execute('SELECT password FROM user').fetchone()[0].startswith('$2'))

    def test_default_path_in_isolated_workspace(self):
        wasm = Path('node_modules/sql.js/dist/sql-wasm.wasm')
        (self.root / wasm).parent.mkdir(parents=True)
        shutil.copyfile(ROOT / wasm, self.root / wasm)
        self.run_cli(command=['node', str(ROOT / 'node_modules/tsx/dist/cli.mjs'), str(ROOT / ENTRY)],
                     cwd=self.root, TL_ADMIN_USERNAME='ignored', TL_ADMIN_PASSWORD=secrets.token_hex(12))
        self.assert_database(self.root / 'data' / 'empty.db')
        self.assertFalse((self.root / 'data' / 'tracinglight.db').exists())
        self.assertFalse((self.root / '.env').exists())

    def test_pnpm_new_path_and_exclusive_creation(self):
        pnpm = ['cmd.exe', '/d', '/c', 'pnpm'] if os.name == 'nt' else ['pnpm']
        self.run_cli(self.output, command=[*pnpm, 'db:empty'])
        self.assert_database(self.output)
        before = self.output.read_bytes()
        self.run_cli('--output', self.output, success=False)
        self.assertEqual(self.output.read_bytes(), before)

    def test_first_admin_login(self):
        auth = dict(TL_ADMIN_USERNAME='first_user', TL_ADMIN_PASSWORD=secrets.token_hex(18))
        self.run_cli('--admin', '--output', self.output, **auth)
        self.assert_database(self.output, admin=True)
        self.run_cli(command=['node', '--import', 'tsx', '-e', LOGIN],
                     DATABASE_PATH=str(self.output), JWT_SECRET=secrets.token_hex(32), **auth)

    def test_bad_arguments_and_credentials_leave_no_output(self):
        for args in [('--admin',), ('--unknown',), (self.root / 'other.db',), ('--admin', '--admin')]:
            self.run_cli(self.output, *args, success=False)
        for password in ('short', 'x'*73, '密'*25, ' '+secrets.token_hex(10)):
            self.run_cli(self.output, '--admin', success=False,
                         TL_ADMIN_USERNAME='owner', TL_ADMIN_PASSWORD=password)
        self.assertFalse(self.output.exists())

    def test_active_path_and_recovery_files_are_protected(self):
        self.run_cli(self.output, success=False, DATABASE_PATH=str(self.output))
        self.output.parent.mkdir(exist_ok=True)
        wal = Path(str(self.output)+'-wal')
        wal.write_bytes(b'recovery')
        self.run_cli(self.output, success=False)
        self.assertEqual(wal.read_bytes(), b'recovery')
        self.assertFalse(self.output.exists())

    @unittest.skipUnless(os.name == 'nt', 'Windows entry point')
    def test_batch_entry(self):
        batch = ['cmd.exe', '/d', '/c', 'init-db.bat', 'empty']
        self.run_cli(self.output, command=batch)
        self.assert_database(self.output)
        self.run_cli(self.output, command=batch, success=False)
        admin = self.root / 'personal.db'
        self.run_cli(admin, '--admin', command=batch, TL_ADMIN_USERNAME='owner',
                     TL_ADMIN_PASSWORD=secrets.token_hex(16))
        self.assert_database(admin, admin=True)


if __name__ == '__main__':
    unittest.main()
