'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useBuyerRefundActions } from '@/lib/use-buyer-refund-actions';
import { refundChoiceKey } from '@/lib/marketplace-refunds';
import { formatMoney } from '@/lib/marketplace';

export function BuyerRefundActionListener({ enabled, userId }: { enabled: boolean; userId: string }) {
  const { choices } = useBuyerRefundActions(enabled ? userId : undefined);
  const pathname = usePathname();
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  const storageKey = `dairiq.refund-alerts.${userId}`;
  useEffect(() => {
    try { setDismissed(JSON.parse(localStorage.getItem(storageKey) ?? '[]')); }
    catch { setDismissed([]); }
    setReady(true);
  }, [storageKey]);

  const choice = ready && enabled ? choices.find(c =>
    !dismissed.includes(refundChoiceKey(c)) && pathname !== `/app/marketplace/orders/${c.order_id}`
  ) : undefined;
  const dismiss = () => {
    if (!choice) return;
    const next = [...dismissed, refundChoiceKey(choice)];
    setDismissed(next);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* session dismissal still works */ }
  };
  if (!choice) return null;
  return <Dialog open onOpenChange={open => { if (!open) dismiss(); }}>
    <DialogContent className="max-w-[calc(100%-2rem)] sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Choose your refund destination</DialogTitle>
        <DialogDescription>
          Order {choice.order_number} · {formatMoney(Number(choice.amount), choice.currency)}. Your original payment method is the default. You may choose wallet credit instead.
        </DialogDescription>
      </DialogHeader>
      <p className="text-sm text-muted-foreground">Dismiss this alert to keep the original-payment review moving. Your choice remains available in My Orders while eligible.</p>
      <div className="flex flex-col gap-2">
        <Button asChild><Link href={`/app/marketplace/orders/${choice.order_id}#refund-decision`} onClick={dismiss}>Review refund</Link></Button>
        <Button variant="outline" onClick={dismiss}>Not now</Button>
      </div>
    </DialogContent>
  </Dialog>;
}
