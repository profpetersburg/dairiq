'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useBuyerDeliveryCodes, type BuyerDeliveryCode } from '@/lib/use-buyer-delivery-codes';
import { useBuyerDeliverySound } from '@/lib/use-buyer-delivery-sound';
import { usePreferences } from '@/lib/preferences-context';
import type { BuyerDeliveryNotification } from '@/lib/use-buyer-delivery-notifications';

export function DeliveryCodeDisplay({ delivery }: { delivery: BuyerDeliveryCode }) {
  return <div className="space-y-3">
    <div className="rounded-xl border border-primary/30 bg-primary/5 px-3 py-4 text-center">
      <p className="text-xs font-medium text-muted-foreground">Your delivery code</p>
      <p className="mt-2 font-mono text-4xl font-bold tracking-[0.18em] tabular-nums" data-numeric>{delivery.code}</p>
    </div>
    <p className="text-sm text-muted-foreground">Share this code with your driver only after you have received your goods. Never share it over the phone before delivery.</p>
  </div>;
}

export function BuyerDeliveryCodeListener({ userId, notifications, markRead }: { userId: string; notifications: BuyerDeliveryNotification[]; markRead: (id: string) => Promise<void> }) {
  const { notificationSoundEnabled, preferencesLoaded } = usePreferences();
  const codes = useBuyerDeliveryCodes(userId);
  // Dismissal is session-local and contains only an assignment identifier, not the code.
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const delivery = codes.find(c => !dismissed.has(c.assignment_id));
  useBuyerDeliverySound(delivery?.assignment_id, notificationSoundEnabled, preferencesLoaded);
  const viewOrder = () => {
    const notification = notifications.find(n => n.assignment_id === delivery?.assignment_id && n.status === 'ACTIVE');
    if (notification) void markRead(notification.id);
    dismiss();
  };
  const dismiss = () => {
    if (delivery) setDismissed(previous => new Set([...Array.from(previous), delivery.assignment_id]));
  };
  if (!delivery) return null;
  return <Dialog open onOpenChange={open => { if (!open) dismiss(); }}>
    <DialogContent className="max-w-[calc(100%-2rem)] sm:max-w-md">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-primary"/> Your driver has arrived</DialogTitle>
        <DialogDescription>Order {delivery.order_number} is ready for handover.</DialogDescription>
      </DialogHeader>
      <DeliveryCodeDisplay delivery={delivery}/>
      <div className="flex flex-col gap-2">
        <Button asChild><Link href={`/app/marketplace/orders/${delivery.order_id}#delivery-confirmation-code`} onClick={viewOrder}>View order</Link></Button>
        <Button variant="outline" onClick={dismiss}>Close</Button>
      </div>
    </DialogContent>
  </Dialog>;
}

export function BuyerDeliveryCodePanel({ userId, orderId }: { userId?: string; orderId: string }) {
  const code = useBuyerDeliveryCodes(userId).find(c => c.order_id === orderId);
  if (!code) return null;
  return <section id="delivery-confirmation-code" className="scroll-mt-24 rounded-xl border bg-card p-4 space-y-3">
    <h2 className="flex items-center gap-2 font-semibold"><ShieldCheck className="h-5 w-5 text-primary"/> Confirm delivery</h2>
    <DeliveryCodeDisplay delivery={code}/>
  </section>;
}
