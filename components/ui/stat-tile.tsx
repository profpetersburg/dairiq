import * as React from 'react';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';

import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export type StatTone = 'primary' | 'success' | 'warning' | 'danger' | 'info' | 'accent' | 'neutral';

const toneIcon: Record<StatTone, string> = {
  primary: 'bg-brand-50 text-brand-700',
  success: 'bg-leaf-50 text-leaf-700',
  warning: 'bg-gold-50 text-gold-700',
  danger: 'bg-danger-50 text-danger-700',
  info: 'bg-info-50 text-info-700',
  accent: 'bg-gold-50 text-gold-700',
  neutral: 'bg-muted text-muted-foreground',
};

export interface StatTileProps {
  label: string;
  value: React.ReactNode;
  /** Secondary line under the value — a unit, date range or comparison basis. */
  hint?: React.ReactNode;
  icon?: React.ElementType;
  tone?: StatTone;
  /** Signed change, e.g. 4.2 renders as +4.2%. Sign decides the arrow. */
  delta?: number | null;
  /** What the change is measured against, e.g. "vs last week". */
  deltaLabel?: string;
  /** Rising is not always good (costs, mortality), so the caller decides. */
  higherIsBetter?: boolean;
  loading?: boolean;
  className?: string;
}

export function StatTile({
  label,
  value,
  hint,
  icon: Icon,
  tone = 'primary',
  delta,
  deltaLabel,
  higherIsBetter = true,
  loading = false,
  className,
}: StatTileProps) {
  if (loading) {
    return (
      <Card className={cn('rounded-2xl border-border/80 p-4 shadow-[0_1px_3px_rgba(15,61,46,0.035)] sm:p-5', className)} aria-busy="true">
        <div className="h-3 w-20 animate-pulse rounded bg-muted" />
        <div className="mt-3 h-7 w-24 animate-pulse rounded bg-muted" />
        <div className="mt-2 h-3 w-16 animate-pulse rounded bg-muted" />
      </Card>
    );
  }

  const hasDelta = typeof delta === 'number' && Number.isFinite(delta);
  const rising = hasDelta && delta! > 0;
  const flat = hasDelta && delta === 0;
  const good = rising ? higherIsBetter : !higherIsBetter;
  const DeltaIcon = flat ? Minus : rising ? ArrowUpRight : ArrowDownRight;

  return (
    <Card className={cn('group rounded-2xl border-border/80 p-4 shadow-[0_1px_3px_rgba(15,61,46,0.035)] transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:border-primary/25 hover:shadow-elevate sm:p-5', className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold tracking-wide text-muted-foreground">{label}</p>
          <p
            data-numeric
            className="mt-2 truncate font-display text-2xl font-bold tabular-nums tracking-tight sm:text-[1.7rem]"
          >
            {value}
          </p>
          {hint && <p className="mt-0.5 truncate text-xs text-muted-foreground">{hint}</p>}
          {hasDelta && (
            <p className="mt-1.5 flex items-center gap-1 text-xs font-medium">
              <span
                className={cn(
                  'inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5',
                  flat
                    ? 'bg-muted text-muted-foreground'
                    : good
                      ? 'bg-leaf-50 text-leaf-700'
                      : 'bg-danger-50 text-danger-700'
                )}
              >
                <DeltaIcon className="h-3 w-3" aria-hidden="true" />
                {rising ? '+' : ''}
                {delta!.toFixed(1)}%
              </span>
              {deltaLabel && <span className="text-muted-foreground">{deltaLabel}</span>}
            </p>
          )}
        </div>
        {Icon && (
          <div
            className={cn(
              'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-transform duration-300 ease-smooth group-hover:scale-105',
              toneIcon[tone]
            )}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
          </div>
        )}
      </div>
    </Card>
  );
}
