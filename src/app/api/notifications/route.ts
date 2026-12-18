import { NextRequest, NextResponse } from 'next/server';
import { getDb, saveDb } from '@/storage/database/db';
import { requireAuth } from '@/lib/server-auth';
import { and, eq, desc, sql } from 'drizzle-orm';
import { notification } from '@/storage/database/shared/schema';

export async function GET(request: NextRequest) {
  try {
    const authUser = await requireAuth(request);
    if (!authUser) return NextResponse.json({ error: '未登录' }, { status: 401 });
    const db = getDb();

    const params = request.nextUrl.searchParams;
    const requested = Number(params.get('page') ?? 1);
    const pageSize = Number(params.get('pageSize') ?? 30);
    const query = params.get('q')?.trim() || '';
    if (!Number.isSafeInteger(requested) || requested < 1 ||
        !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 50 || query.length > 100) {
      return NextResponse.json({ error: '分页或搜索条件无效' }, { status: 400 });
    }

    const owner = eq(notification.user_id, authUser.userId);
    const matches = query
      ? sql`instr(lower(coalesce(${notification.title}, '') || ' ' || coalesce(${notification.content}, '')), lower(${query})) > 0`
      : sql`1`;
    // 搜索只影响列表和页数，未读角标始终统计本账号的全部通知。
    const [{ total, unread }] = await db.select({
      total: sql<number>`count(case when ${matches} then 1 end)`,
      unread: sql<number>`count(case when coalesce(${notification.is_read}, 0) = 0 then 1 end)`,
    }).from(notification).where(owner).execute();
    const page = Math.min(requested, Math.ceil(total / pageSize) || 1);
    const rows = await db.select().from(notification)
      .where(and(owner, matches)).orderBy(desc(notification.id))
      .limit(pageSize).offset((page - 1) * pageSize).execute();

    const data = rows.map((n) => ({
      id: n.id,
      type: n.type,
      title: n.title,
      message: n.content,
      link: n.link,
      read: !!n.is_read,
      time: n.created_at,
    }));

    return NextResponse.json({ success: true, data, unread, total, page, viewerId: authUser.userId },
      { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (e) {
    if (e && typeof (e as { status?: number }).status === 'number') return e as NextResponse;
    console.error('Get notifications error:', e);
    return NextResponse.json({ error: '获取通知失败' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const authUser = await requireAuth(request);
    if (!authUser) return NextResponse.json({ error: '未登录' }, { status: 401 });
    const db = getDb();

    const body = await request.json().catch(() => null);
    const { id, all, viewerId } = body ?? {};
    const single = Number.isSafeInteger(id) && id > 0 && all === undefined;
    if (!single && !(all === true && id === undefined)) {
      return NextResponse.json({ error: '请选择要标记的通知' }, { status: 400 });
    }
    if (viewerId !== undefined && viewerId !== authUser.userId) {
      return NextResponse.json({ error: '登录账号已切换，请刷新页面' }, { status: 403 });
    }
    const owner = eq(notification.user_id, authUser.userId);
    const target = single ? and(owner, eq(notification.id, id)) : owner;
    if (single) {
      const [row] = await db.select({ id: notification.id }).from(notification).where(target).limit(1).execute();
      if (!row) return NextResponse.json({ error: '无权操作' }, { status: 403 });
    }
    await db.update(notification).set({ is_read: true }).where(target).execute();
    saveDb();

    return NextResponse.json({ success: true });
  } catch (e) {
    if (e && typeof (e as { status?: number }).status === 'number') return e as NextResponse;
    console.error('Mark notification read error:', e);
    return NextResponse.json({ error: '操作失败' }, { status: 500 });
  }
}
