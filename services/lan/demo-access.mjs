import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// One local operator approval is consumed by a single login-directory request.
// The address is never added to the persistent LAN allowlist.
export function mobileDirectory(directory) {
  const pending = join(directory,'demo-once.json');
  return req => {
    const token = /(?:^|;\s*)tl_demo_device=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie ?? '')?.[1];
    const record = value => join(directory,'demo-' + createHash('sha256').update(value).digest('hex') + '.device');
    const maxAge = 365 * 86400;
    try {
      if (token && existsSync(record(token)) && Number(readFileSync(record(token),'utf8')) > Date.now()) {
        return {granted:true};
      }
      if (!existsSync(pending)) return {};
      const approval = JSON.parse(readFileSync(pending,'utf8'));
      const remaining = approval.expires - Date.now();
      if (approval.address !== req.socket.remoteAddress || !(remaining > 0 && remaining <= 120000)) return {};
      unlinkSync(pending);
      const key = randomBytes(32).toString('hex');
      writeFileSync(record(key),String(Date.now()+maxAge*1000),{flag:'wx',mode:0o600});
      return {
        granted:true,
        cookie:'tl_demo_device='+key+'; Path=/api/auth/login; Secure; HttpOnly; SameSite=Strict; Max-Age='+maxAge,
      };
    } catch (error) {
      console.warn('演示设备授权不可用',error.code);
      return {};
    }
  };
}
