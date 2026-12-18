'use client';

import { useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { usePreferences } from '@/lib/preferences-context';
import { formatMoney, type DeliveryHistoryItem } from '@/lib/marketplace';

/** Net earnings for the last seven days, derived from the delivery history already loaded. */
export function DriverEarningsChart({
  history,
  currency,
}: {
  history: DeliveryHistoryItem[];
  currency: string;
}) {
  const { t } = usePreferences();

  const days = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const slots = Array.from({ length: 7 }, (_, offset) => {
      const date = new Date(today);
      date.setDate(today.getDate() - (6 - offset));
      return {
        key: date.toDateString(),
        label: date.toLocaleDateString(undefined, { weekday: 'short' }),
        total: 0,
        isToday: offset === 6,
      };
    });
    const byKey = new Map(slots.map((slot) => [slot.key, slot]));
    for (const item of history) {
      if (item.assignment_status !== 'COMPLETED' || !item.completed_at) continue;
      const slot = byKey.get(new Date(item.completed_at).toDateString());
      if (slot) slot.total += Number(item.net_earnings) || 0;
    }
    return slots;
  }, [history]);

  const max = Math.max(1, ...days.map((day) => day.total));
  const weekTotal = days.reduce((sum, day) => sum + day.total, 0);
  const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
  const title = t('mp.drv.chart.title', undefined, 'Net earnings, last 7 days');

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{title}</CardTitle>
        <p className="text-sm text-muted-foreground tabular-nums">{formatMoney(weekTotal, currency)}</p>
      </CardHeader>
      <CardContent>
        <div
          role="img"
          aria-label={`${title}: ${days.map((day) => `${day.label} ${formatMoney(day.total, currency)}`).join(', ')}`}
          className="flex h-44 items-end gap-2"
        >
          {days.map((day) => (
            <div key={day.key} className="flex h-full min-w-0 flex-1 flex-col justify-end text-center">
              <span className="mb-1 text-xs tabular-nums text-muted-foreground">
                {day.total > 0 ? compact.format(day.total) : ''}
              </span>
              <div
                aria-hidden="true"
                className={cn('w-full rounded-t-lg', day.isToday ? 'bg-accent' : 'bg-primary/60')}
                style={{ height: `${day.total > 0 ? Math.max(6, (day.total / max) * 100) : 2}%`, maxHeight: '8rem' }}
              />
              <span className={cn('mt-1.5 text-xs', day.isToday ? 'font-semibold text-foreground' : 'text-muted-foreground')}>
                {day.label}
              </span>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
