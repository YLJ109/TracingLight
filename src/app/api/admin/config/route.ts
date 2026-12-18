import { DEEPSEEK_MODEL, DEEPSEEK_URL, usesDeepSeek } from '@/lib/ai/provider';
import { isPlaceholderKey } from '@/lib/ai/client';
import { NextRequest, NextResponse } from 'next/server';
import { getDb, saveDb } from '@/storage/database/db';
import { requireAuth } from '@/lib/server-auth';
import { eq } from 'drizzle-orm';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { resolve } from 'path';
import { systemConfig, auditLog, notification } from '@/storage/database/shared/schema';

/** 管理端在线配置 → .env 的映射。AI 相关 key 保存时同步写回 .env，保证重启/重置 DB 后仍生效 */
const ENV_SYNC_MAP: Record<string, string> = {
  ai_api_key: 'ZHIPU_API_KEY',
  ai_base_url: 'ZHIPU_BASE_URL',
  ai_model: 'ZHIPU_MODEL',
};

function syncToEnv(key: string, value: string) {
  const envKey = ENV_SYNC_MAP[key];
  if (!envKey) return true;
  const envPath = resolve(process.cwd(), '.env');
  try {
    let content = existsSync(envPath) ? readFileSync(envPath, 'utf8') : '';
    const re = new RegExp(`^${envKey}=.*$`, 'm');
    if (re.test(content)) {
      content = content.replace(re, () => `${envKey}=${value}`);
    } else {
      content = content.replace(/\n?$/, '') + `\n${envKey}=${value}\n`;
    }
    writeFileSync(envPath, content);
    return true;
  } catch { return false; }
}

export async function GET(request: NextRequest) {
  try {
    const authUser = await requireAuth(request, 'admin');
    if (!authUser) return NextResponse.json({ error: '未登录或无权访问' }, { status: 401 });
    const db = getDb();

    const configs = await db.select().from(systemConfig).execute();
    const key = process.env.DEEPSEEK_API_KEY?.trim();
    const managedAI = usesDeepSeek() ? {
      model: DEEPSEEK_MODEL, baseUrl: DEEPSEEK_URL, configured: Boolean(key && !isPlaceholderKey(key)),
    } : undefined;
    const visible = managedAI ? configs.filter(row => !Object.hasOwn(ENV_SYNC_MAP, row.key)) : configs;
    const data=visible.map(row=>row.key==='ai_api_key'
      ? {key:row.key,value:'',configured:Boolean(row.value?.trim())} : row);
    return NextResponse.json({ success:true,data,managedAI },{headers:{'Cache-Control':'private, no-store'}});
  } catch (e) {
    if (e && typeof (e as { status?: number }).status === 'number') return e as NextResponse;
    console.error('Get config error:', e);
    return NextResponse.json({ error: '获取配置失败' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const authUser = await requireAuth(request, 'admin');
    if (!authUser) return NextResponse.json({ error: '未登录或无权访问' }, { status: 401 });
    const db = getDb();

    const body = await request.json().catch(()=>null) ?? {};
    const { key, value } = body;
    if (key==='notify_test') {
      const test=db.insert(notification).values({user_id:authUser.userId,type:'system',title:'站内通知测试',
        content:'管理员站内通知测试成功',link:'/admin/settings'}).returning({id:notification.id}).get();
      saveDb();
      return NextResponse.json({success:true,id:test.id});
    }
    if (typeof key!=='string' || typeof value!=='string' || /[\r\n]/.test(value))
      return NextResponse.json({error:'设置格式错误'},{status:400});
    if (usesDeepSeek() && Object.hasOwn(ENV_SYNC_MAP, key))
      return NextResponse.json({error:'DeepSeek 由服务器配置，无法在线修改'},{status:409});
    if (key==='ai_daily_cost' && value!=='' && !/^\d{1,8}(\.\d{1,2})?$/.test(value))
      return NextResponse.json({error:'每日费用上限须为非负金额，最多两位小数'},{status:400});
    if (key==='ai_daily_calls' && value!=='' && !/^\d{1,8}$/.test(value))
      return NextResponse.json({error:'每日次数上限须为非负整数，最多八位'},{status:400});
    if (['rate_input','rate_output','rate_cached_input'].includes(key) && value!=='' && !/^\d{1,8}(\.\d{1,8})?$/.test(value))
      return NextResponse.json({error:'单价应为非负数字，最多八位小数'},{status:400});
    if (key.startsWith('notify_') && !['on','off'].includes(value))
      return NextResponse.json({error:'请选择开启或关闭'},{status:400});
    if (key==='ai_api_key' && !value.trim())
      return NextResponse.json({error:'请输入新密钥，现有配置未更改'},{status:400});
    if (value.length>4096 || !/^[a-z][a-z0-9_]{0,79}$/.test(key))
      return NextResponse.json({error:'请检查配置名称或长度'},{status:400});

    const existing = await db.select().from(systemConfig).where(eq(systemConfig.key, key)).execute();
    if (!existing.length && ![...Object.keys(ENV_SYNC_MAP),'rate_model','rate_input','rate_output','rate_cached_input','ai_daily_cost','ai_daily_calls','notify_attendance','notify_classroom'].includes(key))
      return NextResponse.json({error:'未知配置项'},{status:400});
    if (existing.length > 0) {
      await db.update(systemConfig).set({ value: String(value), updated_at: new Date().toISOString() })
        .where(eq(systemConfig.key, key)).execute();
    } else {
      await db.insert(systemConfig).values({ key, value: String(value), updated_at: new Date().toISOString() }).execute();
    }

    await db.insert(auditLog).values({
      operator_id: authUser.userId,
      operator_name: authUser.username,
      action: 'update_config',
      target_type: 'system_config',
      target_id: key,
      detail: `更新配置 ${key}`,
    }).execute();
    saveDb();

    // AI 相关配置同步写回 .env（ai_api_key → ZHIPU_API_KEY 等），重启/重置 DB 后仍生效
    if (!syncToEnv(key,value)) return NextResponse.json({
      error:'数据库已保存，但环境文件同步失败，请核对 .env 写入权限',
    },{status:500});

    return NextResponse.json({ success: true });
  } catch (e) {
    if (e && typeof (e as { status?: number }).status === 'number') return e as NextResponse;
    console.error('Update config error');
    return NextResponse.json({ error: '更新配置失败' }, { status: 500 });
  }
}
