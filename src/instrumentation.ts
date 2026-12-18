/** 仅在 Node 运行时初始化 SQLite，与自定义服务器复用同一个初始化任务。 */
export async function register(): Promise<void> {
  if (typeof process === 'undefined') return;
  if (process.env.NEXT_RUNTIME && process.env.NEXT_RUNTIME !== 'nodejs') return;
  if (process.env.NEXT_PHASE === 'phase-production-build') return;

  const { initDb } = await import('./storage/database/db');
  try {
    await initDb();
  } catch (err) {
    // 数据库暂不可达时仅告警，不让 next start 直接崩溃；
    // server.ts 的请求层会在 DB 恢复后按需重试 initDb。
    console.warn(
      '⚠️  数据库初始化失败（启动继续，数据接口将在 DB 恢复后重试）：',
      (err as Error)?.message || err,
    );
  }
}