import { execFile } from 'node:child_process';
import { createSocket } from 'node:dgram';
import { networkInterfaces } from 'node:os';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { privateAddress } from './gateway.mjs';

const run = promisify(execFile);
const script = fileURLToPath(new URL('./interfaces.ps1', import.meta.url));
const number = ip => ip.split('.').reduce((value, octet) => value * 256 + Number(octet), 0);
const dotted = n => [24,16,8,0].map(bits => (n >>> bits) & 255).join('.');

export function lanNetwork({address, prefix, hotspot}) {
  if (!privateAddress(address) || !Number.isInteger(prefix) || prefix < 8 || prefix > 30) return null;
  const size = 2 ** (32 - prefix);
  const base = Math.floor(number(address) / size) * size;
  const end = base + size - 1;
  if (!privateAddress(dotted(base)) || !privateAddress(dotted(end))) return null;
  const contains = ip => privateAddress(ip) && number(ip) > base && number(ip) < end;
  if (!contains(address)) return null;
  const destinations = [dotted(end)];
  if (contains(hotspot) && hotspot !== address) destinations.push(hotspot);
  return {address, contains, destinations, key: [address, prefix, ...destinations].join('/')};
}

// No request listener, device scan, user data or credentials in the announcement.
export function announce(network, id) {
  const socket = createSocket('udp4');
  const data = Buffer.from('TracingLight/1 ' + id);
  let timer;
  socket.on('error', error => console.warn('局域网发现不可用', error.code));
  socket.bind(0, network.address, () => {
    socket.setBroadcast(true);
    const send = () => {
      for (const dst of network.destinations) socket.send(data, 5000, dst);
    };
    send();
    timer = setInterval(send, 2000);
  });
  return () => { clearInterval(timer); socket.close(); };
}

export function trackNetworks(start) {
  const running = new Map();
  return networks => {
    const next = new Map(networks.map(lanNetwork).filter(Boolean).map(net => [net.key, net]));
    for (const [key, stop] of running) {
      if (!next.has(key)) { stop(); running.delete(key); }
    }
    for (const [key, net] of next) {
      if (!running.has(key)) running.set(key, start(net, () => running.delete(key)));
    }
  };
}

export function watchNetworks(shell, start) {
  const update = trackNetworks(start);
  let signature, last = 0, checking = false, previous = [];
  const refresh = async () => {
    if (checking) return;
    const current = Object.values(networkInterfaces()).flat().filter(n => n.family === 'IPv4');
    const next = JSON.stringify(current.map(n => n.cidr).sort());
    if (signature === next && Date.now() - last < 60000) return;
    checking = true;
    try {
      // Stop advertising addresses which have gone away before looking up new routes.
      update(previous.filter(old => current.some(n => n.cidr === old.address + '/' + old.prefix)));
      const {stdout} = await run(shell, ['-NoProfile','-NonInteractive','-File',script],
        {windowsHide:true,timeout:12000});
      previous = JSON.parse(stdout);
      update(previous);
      signature = next;
      last = Date.now();
    } catch (error) {
      console.warn('无法读取局域网网卡，稍后重试。', error.code);
    } finally { checking = false; }
  };
  void refresh();
  setInterval(refresh, 4000);
}
