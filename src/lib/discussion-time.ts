import { formatLocaleDate, normalizeSqliteTimestamp } from './date';
import type { Locale } from '@/i18n/catalog';

export function fmtTime(t: string, locale: Locale, translate: (text: string) => string, now = Date.now()): string {
  if (!t) return '';
  const d = new Date(normalizeSqliteTimestamp(t));
  if (Number.isNaN(d.getTime())) return t;
  const diffMin = Math.floor((now - d.getTime()) / 60000);
  if (diffMin < 1) return translate('刚刚');
  if (diffMin < 60) return translate(`${diffMin} 分钟前`);
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return translate(`${diffHour} 小时前`);
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return translate(`${diffDay} 天前`);
  return formatLocaleDate(t, locale);
}
