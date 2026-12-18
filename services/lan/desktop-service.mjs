import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { setTimeout as delay } from 'node:timers/promises';
import { configuration, gatewayHandler } from './gateway.mjs';
import { announce, watchNetworks } from './discovery.mjs';
import { mobileDirectory } from './demo-access.mjs';
import { dirname } from 'node:path';

const config = process.argv.length > 2 ? configuration(process.argv.slice(2)) : null;
if (process.platform === 'win32') {
  // The launcher locates only this dedicated console, including while it is hidden.
  process.title = `溯光 TracingLight · 教学服务 (${process.pid})`;
  // Windows delivers SIGHUP when the console's close button is used.
  process.once('SIGHUP', () => process.exit(0));
}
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
function listen(network, failed) {
  const address = network?.address ?? config.bind;
  const options = network ? {
    ...config, bind:address, localPeer:network.contains,
    deviceAccess:mobileDirectory(dirname(config.cert)),
    allow:address === config.bind ? config.allow : new Set([address]),
  } : config;
  const server = createServer({
    cert: readFileSync(config.cert), key: readFileSync(config.key),
    minVersion: 'TLSv1.2', headersTimeout: 15000, requestTimeout: 120000,
  }, gatewayHandler(options));
  let stop;
  server.on('error', error => {
    console.error('局域网服务启动失败', error.code);
    failed?.();
  });
  server.listen(5000, address, () => {
    console.log('手机连接地址', address, '端口 5000');
    if (network) stop = announce(network, process.env.TL_LAN_DISCOVERY);
  });
  return () => { stop?.(); server.close(); server.closeAllConnections(); };
}

if (config) {
  if (process.platform === 'win32' && /^[a-f0-9]{24}$/.test(process.env.TL_LAN_DISCOVERY ?? '')) {
    watchNetworks(process.env.TL_LAN_SHELL, listen);
  } else listen();
}
