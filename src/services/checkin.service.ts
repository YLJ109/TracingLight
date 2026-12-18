import { eq } from 'drizzle-orm';
import { getDb } from '@/storage/database/db';
import { signInSummary } from '@/storage/database/shared/schema';

/** 7 天周期奖励：第 7 天大奖 */
export const CYCLE_POINTS = [2, 3, 5, 5, 8, 8, 20];

/** 北京时间“本地日”（北京 0-8 点 UTC 仍是前一天，须 +8h 对齐） */
export const today = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
export const nowStr = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
export const monthOf = (d: string) => d.slice(0, 7);

/** 日期加减天数 */
export function addDays(dateStr: string, days: number): string {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 唯一约束冲突判定 */
export function isUniqueViolation(e: unknown): boolean {
  const msg = String((e as Error)?.message || e || '');
  return msg.toUpperCase().includes('UNIQUE');
}

/** 在给定句柄上获取（或惰性创建）签到汇总；并发首建 UNIQUE 冲突用 INSERT+重查规避 */
export function getOrCreateSummaryOn(q: Pick<ReturnType<typeof getDb>, "select" | "insert">, user_id: number) {
  let s = (q.select().from(signInSummary)
    .where(eq(signInSummary.user_id, user_id)).limit(1).all())[0];
  if (!s) {
    try {
      q.insert(signInSummary).values({
        user_id, current_streak: 0, max_streak: 0, last_sign_date: null,
        total_days: 0, month: monthOf(today()), month_days: 0, year_days: 0,
        remedy_cards: 1, updated_at: nowStr(),
      }).run();
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
    }
    s = (q.select().from(signInSummary)
      .where(eq(signInSummary.user_id, user_id)).limit(1).all())[0];
  }
  return s;
}

export function getOrCreateSummary(user_id: number) {
  return getOrCreateSummaryOn(getDb(), user_id);
}
