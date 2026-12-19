// Date keys represent farm calendar days, not browser-local instants.
export function farmTimeZone(timezone?: string | null): string {
  if (timezone) {
    try { new Intl.DateTimeFormat('en', { timeZone: timezone }); return timezone; }
    catch { /* Legacy or invalid farm setting. */ }
  }
  return 'Africa/Nairobi';
}
export function farmDateKey(now: Date, timezone?: string | null): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: farmTimeZone(timezone), year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)?.value;
  return [part('year'), part('month'), part('day')].join('-');
}
export function calendarDays(today: string, count: number): string[] {
  return Array.from({ length: count }, (_, index) => {
    const day = new Date(today + 'T00:00:00Z');
    day.setUTCDate(day.getUTCDate() - (count - 1 - index));
    return day.toISOString().slice(0, 10);
  });
}
export function monthStart(today: string): string {
  return today.slice(0, 7) + '-01';
}
export function dailyMilkTotals(days: string[], records: { date: string; litres: number | string }[]) {
  const totals = new Map(days.map((date) => [date, 0]));
  for (const record of records) {
    if (totals.has(record.date)) totals.set(record.date, totals.get(record.date)! + (Number(record.litres) || 0));
  }
  return days.map((date) => ({ date, litres: Math.round(totals.get(date)! * 10) / 10 }));
}
