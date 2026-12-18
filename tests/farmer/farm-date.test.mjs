import test from 'node:test';
import assert from 'node:assert/strict';
import { farmDateKey, calendarDays, monthStart, dailyMilkTotals, farmTimeZone } from '../../lib/farm-date.ts';

const zone = 'Africa/Nairobi';
const qa = [
  { date: '2026-12-16', litres: 8.5 },
  { date: '2026-12-17', litres: 10.2 },
  { date: '2026-12-18', litres: 12.3 },
];

test('Eldoret rolls over at 21:00 UTC regardless of browser timezone', () => {
  const before = farmDateKey(new Date('2026-12-18T20:59:59.999Z'), zone);
  const after = farmDateKey(new Date('2026-12-18T21:00:00.000Z'), zone);
  assert.equal(before, '2026-12-18');
  assert.equal(after, '2026-12-19');
  for (const today of [before, after]) {
    const days = calendarDays(today, 7);
    const totals = dailyMilkTotals(days, qa);
    assert.equal(days.length, 7);
    assert.equal(totals.at(-1).litres, today === before ? 12.3 : 0);
    assert.deepEqual(totals.filter((day) => day.litres > 0).map((day) => day.litres), [8.5, 10.2, 12.3]);
    assert.equal(totals.reduce((sum, item) => sum + item.litres, 0).toFixed(1), '31.0');
    assert.equal(monthStart(today), '2026-12-01');
  }
});

test('month and year boundaries are calendar days; future records do not enter the chart', () => {
  const today = farmDateKey(new Date('2026-12-31T21:00:00Z'), zone);
  assert.equal(today, '2027-01-01');
  assert.equal(monthStart(today), '2027-01-01');
  assert.deepEqual(calendarDays(today, 3), ['2026-12-30', '2026-12-31', '2027-01-01']);
  assert.equal(dailyMilkTotals([today], [{ date: '2027-01-02', litres: 9 }])[0].litres, 0);
});

test('honors configured timezone, DST, and the Kenya fallback', () => {
  assert.equal(farmDateKey(new Date('2026-12-18T21:00:00Z'), 'America/Los_Angeles'), '2026-12-18');
  assert.equal(farmDateKey(new Date('2026-03-09T06:59:00Z'), 'America/Los_Angeles'), '2026-03-08');
  assert.equal(farmTimeZone(null), zone);
  assert.equal(farmTimeZone('invalid/timezone'), zone);
});

test('new saved record updates the seven-day total in the shared aggregation', () => {
  const days = calendarDays('2026-12-19', 7);
  const points = dailyMilkTotals(days, [...qa, { date: '2026-12-19', litres: 2.5 }]);
  assert.equal(points.at(-1).litres, 2.5);
  assert.equal(points.reduce((sum, item) => sum + item.litres, 0).toFixed(1), '33.5');
});
