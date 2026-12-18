import { readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { isIPv4 } from 'node:net';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const port = 5000;
const usage = 'node services/lan/gateway.mjs --bind IP --allow IP [--allow IP ...] --cert cert.pem --key key.pem [--demo-catalog]';

export function privateAddress(ip) {
  if (!isIPv4(ip)) return false;
  const [a,b] = ip.split('.').map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export function configuration(args) {
  const option = { type: 'string', multiple: true };
  const { values } = parseArgs({ args, options: { bind: option, allow: option, cert: option, key: option,
    'demo-catalog':{type:'boolean',default:false} } });
  for (const field of ['bind','cert','key']) {
    if (values[field]?.length !== 1 || !values[field][0]) throw new Error('Invalid gateway configuration');
  }
  const bind = values.bind[0];
  const allow = new Set([bind, ...(values.allow ?? [])]);
  if (![...allow].every(privateAddress)) throw new Error('Expected individual RFC 1918 IPv4 addresses');
  return { bind, allow, cert: values.cert[0], key: values.key[0], demoCatalog:values['demo-catalog'] };
}

function headersForNextHop(headers) {
  const copy = { ...headers };
  const nominated = (headers.connection ?? '').toLowerCase().split(',').map(name => name.trim());
  for (const name of ['connection','keep-alive','proxy-authenticate','proxy-authorization','proxy-connection',
    'te','trailer','transfer-encoding','upgrade','expect',...nominated]) delete copy[name];
  return copy;
}

function forwardHeaders(req, authority) {
  const headers = headersForNextHop(req.headers);
  if (headers.cookie) {
    headers.cookie=headers.cookie.split(/;\s*/).filter(item=>!item.startsWith('tl_demo_device=')).join('; ');
    if (!headers.cookie) delete headers.cookie;
  }
  for (const name of Object.keys(headers)) {
    if (/^(?:x-forwarded-|x-middleware-|x-invoke-|x-nextjs-|x-now-)/.test(name) ||
      ['forwarded','x-real-ip','x-matched-path','x-rewrite-url','x-original-url','x-http-method-override',
        'content-security-policy'].includes(name)) delete headers[name];
  }
  return {
    ...headers, host: authority, 'x-forwarded-host': authority, 'x-forwarded-port': String(port),
    'x-forwarded-proto':'https', 'x-forwarded-for':req.socket.remoteAddress, 'x-real-ip':req.socket.remoteAddress,
  };
}

function clientHeaders(upstream, authority) {
  const headers = headersForNextHop(upstream.headers);
  if (headers['set-cookie']) {
    headers['set-cookie'] = headers['set-cookie'].map(cookie =>
      /;\s*secure\s*(?:;|$)/i.test(cookie) ? cookie : cookie + '; Secure');
    if (!headers['set-cookie'].length) delete headers['set-cookie'];
  }
  if (headers.location) {
    for (const host of [authority, '127.0.0.1:5000', 'localhost:5000']) {
      const prefix = 'http://' + host + '/';
      if (headers.location.startsWith(prefix)) {
        headers.location = 'https://' + authority + '/' + headers.location.slice(prefix.length);
        break;
      }
    }
  }
  return headers;
}

function pathForPolicy(target) {
  if (!target.startsWith('/') || target.startsWith('//') || target.includes('#')) return null;
  let path;
  try { path = decodeURIComponent(target.split('?',1)[0]); } catch { return null; }
  if (/[\\?#\x00-\x1f]/.test(path) || /%[0-9a-f]{2}/i.test(path) ||
      path.split('/').some(s => s === '.' || s === '..')) return null;
  return path.replace(/\/{2,}/g,'/').replace(/\/+$/,'').toLowerCase();
}

function reply(res, status, payload) {
  if (res.destroyed) return;
  if (res.headersSent) { res.destroy(); return; }
  res.writeHead(status, { 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'private, no-store' });
  res.end(JSON.stringify(payload));
}

// Only the CLI creates a listener. The handler can be exercised with an isolated loopback transport.
export function gatewayHandler({bind, allow, demoCatalog=false, localPeer, deviceAccess}) {
  const authority = bind + ':' + port;
  return (req,res) => {
    const trusted = allow.has(req.socket.remoteAddress);
    const mobile = localPeer && req.headers.host === '127.0.0.1:5000';
    const target = mobile ? '127.0.0.1:5000' : authority;
    if ((!trusted && !(mobile && localPeer(req.socket.remoteAddress))) ||
        req.headersDistinct.host?.length !== 1 || req.headers.host !== target ||
        (req.headers.origin !== undefined && req.headers.origin !== 'https://' + target)) {
      return reply(res,403,{error:'Access denied'});
    }
    const path = pathForPolicy(req.url);
    if (path === null) return reply(res,400,{error:'Invalid request target'});
    if (!['GET','HEAD','POST','PUT','PATCH','DELETE','OPTIONS'].includes(req.method)) {
      return reply(res,405,{error:'Method not allowed'});
    }
    // Both the local service and this gateway must explicitly enable the demo directory.
    const login = /\/api\/auth\/login(?:\.json|\.rsc|\.prefetch\.rsc)?$/.test(path);
    const access=mobile && demoCatalog && req.method==='GET' && path==='/api/auth/login'
      ? deviceAccess?.(req) : undefined;
    if (req.method !== 'POST' && login && (!demoCatalog || !(trusted || access?.granted))) {
      return reply(res,200,{users:[]});
    }

    const fail = () => reply(res,502,{error:'Local service unavailable'});
    const request = http.request({
      hostname:'127.0.0.1', port, method:req.method, path:req.url, headers:forwardHeaders(req,target),
    }, upstream => {
      if (res.destroyed) { upstream.destroy(); return; }
      upstream.on('error',fail);
      const headers=clientHeaders(upstream,target);
      if (access?.cookie) headers['set-cookie']=[...(headers['set-cookie'] ?? []),access.cookie];
      if (login) headers['cache-control']='private, no-store';
      res.writeHead(upstream.statusCode,headers);
      res.flushHeaders();
      upstream.pipe(res);
    });
    request.on('error',fail);
    req.on('error',() => request.destroy());
    res.on('close',() => { if (!res.writableFinished) request.destroy(); });
    req.pipe(request);
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const config = configuration(process.argv.slice(2));
    const server = https.createServer({
      cert:readFileSync(config.cert), key:readFileSync(config.key), minVersion:'TLSv1.2',
      headersTimeout:15000, requestTimeout:120000,
    },gatewayHandler(config));
    server.once('error',() => {
      console.error('无法监听指定局域网地址，请检查网卡与端口。');
      process.exitCode=1;
    });
    server.listen({host:config.bind,port,exclusive:true},() => console.log('局域网 HTTPS 网关已启动。'));
  } catch {
    console.error('请检查私网地址、证书和密钥。', usage);
    process.exitCode=1;
  }
}
