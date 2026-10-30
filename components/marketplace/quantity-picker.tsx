'use client';

import { useState } from 'react';
import { Check, Minus, Plus, ShoppingBasket } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { usePreferences } from '@/lib/preferences-context';
import { formatMoney, formatQuantity } from '@/lib/marketplace';

type QuantityPickerProps = {
  min: number;
  max: number;
  step: number;
  unit: string;
  unitPrice: number;
  currency: string;
  /** How many of this product the basket already holds. */
  inBasket?: number;
  disabled?: boolean;
  onConfirm: (quantity: number) => void;
};

function roundToStep(value: number, step: number): number {
  if (!Number.isFinite(value)) return 0;
  if (step >= 1) return Math.round(value / step) * step;
  return Math.round(value * 100) / 100;
}

/**
 * Collapsed "Add to basket" button that expands into a quantity stepper, so a
 * buyer picks how much they want before the line reaches the basket.
 */
export function QuantityPicker({
  min,
  max,
  step,
  unit,
  unitPrice,
  currency,
  inBasket = 0,
  disabled = false,
  onConfirm,
}: QuantityPickerProps) {
  const { t } = usePreferences();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(() => formatQuantity(min));

  const ceiling = Number.isFinite(max) && max > 0 ? max : Number.POSITIVE_INFINITY;
  const clamp = (value: number) => Math.min(Math.max(roundToStep(value, step), min), ceiling);
  const parsed = Number(text.replace(',', '.'));
  const quantity = Number.isFinite(parsed) ? clamp(parsed) : min;
  const limited = Number.isFinite(ceiling);

  const bump = (delta: number) => setText(formatQuantity(clamp(quantity + delta)));
  const confirm = () => {
    onConfirm(quantity);
    setOpen(false);
  };

  if (!open) {
    return (
      <Button size="sm" className="w-full" disabled={disabled} onClick={() => setOpen(true)}>
        <ShoppingBasket className="mr-1.5 h-3.5 w-3.5" aria-hidden />
        {t('mp.addToBasket')}
      </Button>
    );
  }

  return (
    <div className="space-y-2 rounded-lg border border-border bg-muted/40 p-2.5">
      <div className="flex items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-9 w-9 shrink-0 p-0"
          aria-label={t('mp.qty.decrease')}
          disabled={quantity <= min}
          onClick={() => bump(-step)}
        >
          <Minus className="h-3.5 w-3.5" aria-hidden />
        </Button>

        <Input
          inputMode="decimal"
          className="h-9 min-w-0 flex-1 text-center tabular-nums"
          value={text}
          aria-label={t('mp.qty.label')}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => setText(formatQuantity(quantity))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              confirm();
            }
            if (e.key === 'Escape') setOpen(false);
          }}
        />

        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-9 w-9 shrink-0 p-0"
          aria-label={t('mp.qty.increase')}
          disabled={quantity >= ceiling}
          onClick={() => bump(step)}
        >
          <Plus className="h-3.5 w-3.5" aria-hidden />
        </Button>

        <span className="shrink-0 text-xs text-muted-foreground">{unit}</span>
      </div>

      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs text-muted-foreground">{t('mp.qty.subtotal')}</span>
        <span className="font-display text-sm font-bold tabular-nums">
          {formatMoney(unitPrice * quantity, currency)}
        </span>
      </div>

      {(min > 1 || limited) && (
        <p className="text-xs text-muted-foreground">
          {min > 1 ? t('mp.qty.minHint', { qty: formatQuantity(min), unit }) : ''}
          {min > 1 && limited ? ' · ' : ''}
          {limited ? t('mp.qty.limitHint', { qty: formatQuantity(ceiling), unit }) : ''}
        </p>
      )}

      {inBasket > 0 && (
        <p className="text-xs text-muted-foreground">
          {t('mp.qty.inBasket', { qty: formatQuantity(inBasket) })}
        </p>
      )}

      <div className="flex gap-2">
        <Button type="button" size="sm" variant="ghost" className="flex-1" onClick={() => setOpen(false)}>
          {t('common.cancel')}
        </Button>
        <Button type="button" size="sm" className="flex-1" onClick={confirm}>
          <Check className="mr-1.5 h-3.5 w-3.5" aria-hidden />
          {t('mp.qty.confirm', { qty: formatQuantity(quantity), unit })}
        </Button>
      </div>
    </div>
  );
}
