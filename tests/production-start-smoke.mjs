import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';

const child = spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], {
  env: { ...process.env, NODE_ENV: 'production', TL_HOST: '127.0.0.1', PORT: '5000' },
  stdio: 'inherit',
});
try {
  for (let attempt = 0; attempt < 30; attempt++) {
    if (child.exitCode !== null) break;
    const page = await fetch('http://127.0.0.1:5000/', { signal: AbortSignal.timeout(2000) }).catch(() => null);
    if (page?.ok && (await page.text()).includes('TracingLight')) break;
    if (attempt === 29) throw new Error('Production login page did not start');
    await delay(1000);
  }
  if (child.exitCode !== null) throw new Error('Production process exited');
} finally {
  if (child.exitCode === null) {
    const exit = once(child, 'exit');
    child.kill();
    await exit;
  }
}
