import 'dotenv/config';
import { config } from 'dotenv';
import { createServer } from 'http';
import { randomBytes } from 'node:crypto';
import { parse } from 'url';
import { existsSync, createReadStream, statSync } from 'fs';
import { relative, isAbsolute, resolve } from 'path';
import next from 'next';
import { initDb, isDbReady } from './storage/database/db';
import { user } from './storage/database/shared/schema';
import { startGradingJobs } from './modules/jobs/grading-jobs';

// 独立的本机凭据只由服务端加载。显式设置 AI_PROVIDER 可隔离测试环境。
if (!process.env.AI_PROVIDER && existsSync('.env.deepseek.local')) {
  const loaded = config({ path: '.env.deepseek.local', quiet: true });
  if (loaded.error || loaded.parsed?.AI_PROVIDER !== 'deepseek') {
    throw new Error('请检查 .env.deepseek.local 的读取权限及 AI_PROVIDER 配置');
  }
}

// Next 生产模式在启动时会快照 public 目录，之后新增到 public 的文件不会被静态服务识别（404）。
// 因此对 /uploads/ 下的文件直接读磁盘静态返回，确保上传的头像等立即可访问，无需重启。
const PUBLIC_DIR = resolve(process.cwd(), 'public');
const PROFILE_UPLOADS = process.env.TL_PUBLIC_UPLOAD_DIR;
const MIME: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.css': 'text/css', '.js': 'text/javascript',
  '.json': 'application/json', '.txt': 'text/plain',
};

/** 命中 public 下的已有文件则直接流式返回（true），否则返回 false 交还 Next */
function servePublicFile(req: import('http').IncomingMessage, res: import('http').ServerResponse, pathname: string): boolean {
  if (!pathname.startsWith('/uploads/')) return false;
  const root = PROFILE_UPLOADS ? resolve(PROFILE_UPLOADS) : PUBLIC_DIR;
  const filePath = PROFILE_UPLOADS ? resolve(root, pathname.slice('/uploads/'.length)) : resolve(root, '.' + pathname);
  // 防目录穿越：用 relative 判断，杜绝 URL 编码解码差异、同名前缀目录(public-xxx)、
  // 以及 Windows 盘符大小写等 startsWith 探测不到的绕过；未越界时 relative 结果不会以 .. 开头
  const rel = relative(root, filePath);
  if (PROFILE_UPLOADS && (rel.startsWith('..') || isAbsolute(rel) || !/[\\/]/.test(rel) ||
      !existsSync(filePath) || statSync(filePath).isDirectory())) {
    res.writeHead(404);
    res.end();
    return true;
  }
  if (rel.startsWith('..') || isAbsolute(rel)) return false;
  // Old assignment files occupied the uploads root. Public files now require a category.
  if (/^uploads[\\/][^\\/]+$/i.test(rel)) return false;
  if (!existsSync(filePath) || statSync(filePath).isDirectory()) return false;
  const ext = filePath.slice(filePath.lastIndexOf('.')).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  // 必须监听 error：文件若在读取途中被删除/被锁定，stream 会抛未捕获 error 直接进程崩溃，流式返回前先容错
  const rs = createReadStream(filePath);
  rs.on('error', () => {
    if (!res.headersSent) { res.statusCode = 404; res.end('Not Found'); }
    else res.destroy();
  });
  rs.pipe(res);
  return true;
}

function ensureJwtSecret(): void {
  const secret = process.env.JWT_SECRET?.trim();
  if (!secret || secret.length < 32 || secret === 'change_this_to_a_random_secret_string') {
    throw new Error('JWT_SECRET 缺失或过短，请运行 setup.bat 或在 .env 设置至少 32 位随机密钥');
  }
}

/** 启动自检：生产必然态 Cookie Secure 提醒（HTTP 部署必须 COOKIE_SECURE=false，否则登录成功后 401） */
function checkCookieSecure(): void {
  if (process.env.NODE_ENV !== 'production') return;
  const v = process.env.COOKIE_SECURE;
  if (v === 'true' || v === 'false') return; // 已显式配置，信任其选择
  console.warn(
    '\n' +
    '============================================================\n' +
    '⚠️  COOKIE_SECURE 未设置，生产默认使用 Secure cookie（仅 HTTPS 可用）。\n' +
    '   若本服务通过 HTTP/内网/Coze 对外访问，浏览器会拒存登录 cookie，\n' +
    '   导致「登录成功但随后请求 401 / 数据加载失败」。\n' +
    '   请按部署方式设置环境变量：\n' +
    '     COOKIE_SECURE=false   服务器/Coze/裸 HTTP 必须设 false\n' +
    '     COOKIE_SECURE=true    走 HTTPS 对外时设 true\n' +
    '============================================================\n',
  );
}

const dev = process.env.NODE_ENV !== 'production';
const hostname = process.env.TL_HOST || '127.0.0.1';
const port = Number(process.env.PORT || '5000');
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');
ensureJwtSecret();
const file = process.env.DATABASE_PATH || './data/tracinglight.db';
if (!existsSync(file) || !statSync(file).isFile() || statSync(file).size === 0) {
  throw new Error('数据库缺失或为空，请检查 DATABASE_PATH 或运行 init-db.bat');
}

// Create Next.js app
const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

app.prepare().then(async () => {
  // Cookie Secure 部署自检：生产且未显式配置 COOKIE_SECURE 时，提醒 HTTP 部署需设 false
  checkCookieSecure();
  console.log('Initializing database...');
  try {
    const db = await initDb();
    const uc = (await db.select().from(user).execute()).length;
    console.log(`Database ready (${uc} users loaded).`);
    startGradingJobs();
  } catch (err) {
    console.warn(
      '⚠️  数据库暂不可达，服务器仍将启动；数据相关功能将在数据库恢复后按需重试。',
      (err as Error)?.message || err,
    );
  }

  const expireCaptures = () => {
    void import('./services/exam-captures').then(m=>m.cleanupExamCaptures())
      .catch(()=>console.error('考试截图过期清理失败'));
  };
  expireCaptures();
  setInterval(expireCaptures,15*60*1000).unref();

  const server = createServer(async (req, res) => {
    try {
      const parsedUrl = parse(req.url!, true);
      const pathname = parsedUrl.pathname || '/';
      const desktopMode = process.env.TL_LOCAL_DESKTOP_MODE;
      if (desktopMode === 'standard' || desktopMode === 'demo') res.setHeader('X-TracingLight-Desktop-Mode',desktopMode);
      if (/^\/student\/exams\/\d+\/take\/?$/.test(pathname)) {
        res.setHeader('X-Frame-Options','DENY');
        res.setHeader('X-Content-Type-Options','nosniff');
        res.setHeader('Referrer-Policy','no-referrer');
        if (!dev) {
          // Next 从请求 CSP 提取一次性 nonce，为本次动态页面的引导脚本授权。
          const nonce = randomBytes(18).toString('base64');
          const csp = `script-src 'nonce-${nonce}' 'strict-dynamic'; script-src-attr 'none'; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; connect-src 'self'`;
          req.headers['content-security-policy'] = csp;
          res.setHeader('Content-Security-Policy',csp);
        }
      }
      // 静态优先：解决运行期新增到 public/ 的上传文件（头像等）404 问题
      if (pathname.startsWith('/uploads/') && servePublicFile(req, res, pathname)) return;
      // 启动时若 DB 未就绪，这里按需重试初始化（幂等且具重试语义）；
      // 失败仅忽略并交给具体接口自行报错，不阻塞登录页 / 静态资源。
      if (!isDbReady()) {
        try { await initDb(); startGradingJobs(); } catch {
          res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8', 'Retry-After': '5' });
          res.end(JSON.stringify({ error: '数据库暂不可用，请稍后重试' }));
          return;
        }
      }
      await handle(req, res, parsedUrl);
    } catch (err) {
      console.error('Error occurred handling', req.url, err);
      res.statusCode = 500;
      res.end('Internal server error');
    }
  });
  server.once('error', err => {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'EADDRINUSE') {
      console.error(`\n====================================================`);
      console.error(`端口 ${port} 已被占用，无法启动服务器（因此窗口会退出）。`);
      console.error(`原因与处理：`);
      console.error(`  1) 若本系统已在运行：直接访问 http://localhost:${port} 即可，无需重复启动；`);
      console.error(`  2) 否则请先关闭占用 ${port} 端口的程序，再重新运行 start.bat；`);
      console.error(`====================================================\n`);
    } else {
      console.error('服务器启动失败：');
      console.error(err);
    }
    process.exit(1);
  });
  server.listen(port, hostname, async () => {
    const host = hostname === '0.0.0.0' ? '127.0.0.1' : hostname === '::' ? '::1' : hostname;
    const url = 'http://' + (host.includes(':') ? '[' + host + ']' : host) + ':' + port + '/';
    console.log('Listening on ' + url);
    if (dev || !['127.0.0.1', 'localhost', '::1'].includes(host)) return;
    try {
      const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(15000) });
      if (response.status !== 200 || !(await response.text()).includes('登录')) {
        throw new Error('Unexpected login page, HTTP ' + response.status);
      }
      console.log('[OK] Login page HTTP 200. Open ' + url + ' and keep this window open.');
    } catch (error) {
      const cause = error instanceof Error ? error.cause as NodeJS.ErrnoException | undefined : undefined;
      console.error('[WARN] Login page check failed:', cause?.code ?? String(error));
      console.error('If access is denied, run start.bat in a local Windows terminal. URL: ' + url);
    }
  });
});
