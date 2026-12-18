import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { setTimeout as delay } from 'node:timers/promises';
import { configuration, gatewayHandler } from './gateway.mjs';

const config = process.argv.length > 2 ? configuration(process.argv.slice(2)) : null;
process.env.NODE_ENV = 'production';
process.env.TL_HOST = '127.0.0.1';
process.env.PORT = '5000';
process.env.COOKIE_SECURE = 'false';
await import('../../src/server.ts');

for (let attempt = 0; ; attempt++) {
  const response = await fetch('http://127.0.0.1:5000/', {signal: AbortSignal.timeout(1500)}).catch(() => null);
  if (response?.ok && (await response.text()).includes('TracingLight')) break;
  if (attempt >= 30) throw new Error('教学服务启动超时');
  await delay(500);
}
if (config) {
  const server = createServer({
    cert: readFileSync(config.cert), key: readFileSync(config.key),
    minVersion: 'TLSv1.2', headersTimeout: 15000, requestTimeout: 120000,
  }, gatewayHandler(config));
  server.on('error', error => console.error('局域网服务启动失败', error.code));
  server.listen(5000, config.bind, () => console.log('手机可通过 HTTPS 访问', config.bind));
}
