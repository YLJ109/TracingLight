import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatLocaleDate } from '../src/lib/date';
import { languages, makeTranslator } from '../src/i18n/catalog';
import { fmtTime } from '../src/lib/discussion-time';
import en from '../src/i18n/messages/en.json';

test('date-only values preserve the calendar day in every interface language', () => {
  const value = '2026-01-02';
  for (const locale of Object.keys(languages)) {
    const expected = locale === 'mn-Mong' || locale === 'zh-CN'
      ? value
      : new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value));
    assert.equal(formatLocaleDate(value, locale, true), expected);
  }
});

test('notice timestamps from SQLite use the same instant as UTC ISO timestamps', () => {
  for (const locale of Object.keys(languages)) {
    assert.equal(formatLocaleDate('2026-01-02 01:42:00', locale, true), formatLocaleDate('2026-01-02T01:42:00Z', locale, true));
  }
  assert.equal(formatLocaleDate('invalid', 'en'), 'invalid');
});

test('discussion dates translate relative labels and treat SQLite times as UTC', () => {
  const ui = makeTranslator(en);
  const now = Date.parse('2026-01-03T00:14:00Z');
  assert.equal(fmtTime('2026-01-03 00:02:00', 'en', ui, now), '12 minutes ago');
  assert.equal(fmtTime('2026-01-03T00:13:10Z', 'en', ui, now), 'Just now');
  assert.equal(fmtTime('2026-01-02T20:14:00Z', 'en', ui, now), '4 hours ago');
  assert.equal(fmtTime('2025-12-31T00:14:00Z', 'en', ui, now), '3 days ago');
  const historical = '2025-12-01T15:12:00Z';
  assert.equal(fmtTime(historical, 'mn-Mong', ui, now), formatLocaleDate(historical, 'mn-Mong'));
  assert.equal(fmtTime('invalid', 'en', ui, now), 'invalid');
});
