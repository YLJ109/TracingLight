import { NextRequest, NextResponse } from 'next/server';
import { csvText } from '@/lib/csv';
import { getDb } from '@/storage/database/db';
import { requireAuth } from '@/lib/server-auth';
import { desc, sql, and, type SQL } from 'drizzle-orm';
import { auditLog } from '@/storage/database/shared/schema';

/** 解析页码/页大小，非法数值兜底 */
function clampInt(raw: string | null, fallback: number, min: number, max: number): number {
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/**
 * 审计日志查询接口（仍仅 admin）：
 * 支持筛选 action / operator（操作人关键字）、from / to（日期区间 yyyy-mm-dd），
 * 分页 page / pageSize，返回 { list, total, stats }，stats 为各 action 计数。
 * 默认按 id 倒序。
 */
export async function GET(request: NextRequest) {
  try {
    const authUser = await requireAuth(request, 'admin');
    if (!authUser) return NextResponse.json({ error: '未登录或无权访问' }, { status: 401 });
    const db = getDb();

    const sp = request.nextUrl.searchParams;
    const action = sp.get('action')?.trim() || null;          // 精确 action
    const operator = sp.get('operator')?.trim() || null;      // 操作人关键字
    const from = sp.get('from')?.trim() || null;              // 起 yyyy-mm-dd
    const to = sp.get('to')?.trim() || null;                  // 止 yyyy-mm-dd
    const page = clampInt(sp.get('page'), 1, 1, 100000);
    const pageSize = clampInt(sp.get('pageSize'), 20, 1, 200);

    const validDay=(day:string)=>/^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day))
      && new Date(day).toISOString().slice(0,10)===day;
    if ((from&&!validDay(from)) || (to&&!validDay(to)) || (from&&to&&from>to))
      return NextResponse.json({error:'请检查起止日期'},{status:400});
    // 拼接筛选条件
    const conditions: SQL[] = [];
    if (action) conditions.push(sql`${auditLog.action} = ${action}`);
    if (operator) conditions.push(sql`${auditLog.operator_name} LIKE ${`%${operator}%`}`);
    // created_at 为 'YYYY-MM-DD HH:MM:SS' 文本，按日期前缀/后缀字符串比较即可
    if (from) conditions.push(sql`${auditLog.created_at} >= ${`${from} 00:00:00`}`);
    if (to) conditions.push(sql`${auditLog.created_at} <= ${`${to} 23:59:59`}`);
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    if (sp.get('format')==='csv') {
      const rows=db.select().from(auditLog).where(where).orderBy(desc(auditLog.id)).all();
      return new NextResponse(csvText([['时间','操作人','类型','对象','对象ID','详情'],
        ...rows.map(r=>[r.created_at,r.operator_name??r.operator_id,r.action,r.target_type,r.target_id,r.detail])]),
        {headers:{'Content-Type':'text/csv; charset=utf-8','Cache-Control':'private, no-store',
          'Content-Disposition':'attachment; filename="audit.csv"'}});
    }

    // 总数（过滤后）
    const totalRow = (await db.select({ n: sql<number>`count(*)` }).from(auditLog)
      .where(where).execute())[0];
    const total = totalRow?.n ?? 0;

    // 分页列表，按 id 倒序
    const list = await db.select().from(auditLog)
      .where(where)
      .orderBy(desc(auditLog.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize)
      .execute();

    // 今日新增数（叠加今日过滤条件即可）
    const today = new Date();
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const todayConditions = [...conditions, sql`${auditLog.created_at} >= ${`${todayStr} 00:00:00`}`];
    const todayRow = (await db.select({ n: sql<number>`count(*)` }).from(auditLog)
      .where(and(...todayConditions)).execute())[0];

    // 各 action 计数（全量，供分布统计）
    const statsRows = await db.select({
      action: auditLog.action,
      n: sql<number>`count(*)`,
    }).from(auditLog)
      .groupBy(auditLog.action)
      .orderBy(desc(sql<number>`count(*)`))
      .execute();

    // stats 额外并入今日新增数，供前端统计卡直接使用
    return NextResponse.json({
      success: true,
      data: { list, total, today: todayRow?.n ?? 0, stats: statsRows },
    });
  } catch (e) {
    if (e && typeof (e as { status?: number }).status === 'number') return e as NextResponse;
    console.error('Get audit logs error:', e);
    return NextResponse.json({ error: '获取日志失败' }, { status: 500 });
  }
}