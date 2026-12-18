'use client';

import { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { BellRing, Loader2, Volume2, VolumeX, Truck, Store } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { usePreferences } from '@/lib/preferences-context';
import { playNotificationSound, unlockNotificationSound } from '@/lib/notification-sound';
import { formatMoney, type MarketplaceOrder } from '@/lib/marketplace';
import { toast } from 'sonner';
import { decisionBlocked, pendingOrders } from './portal-workflow';
import { useOrderData } from './use-supplier-data';

const reasons = ['stock', 'prepare', 'price', 'other'] as const;

export function RejectOrderSheet({ order, open, onClose }: {
  order: MarketplaceOrder; open: boolean; onClose: () => void;
}) {
  const { t } = usePreferences();
  const { transition, acting, online, failed } = useOrderData();
  const [reason, setReason] = useState<typeof reasons[number] | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState(false);
  const submit = async () => {
    if (!reason) return;
    setError(false);
    const message = [t(`mp.sui.reason.${reason}`), note.trim()].filter(Boolean).join(': ');
    if (await transition(order, 'CANCELLED', message)) {
      toast.success(t('mp.sord.advanced'));
      onClose();
    } else setError(true);
  };
  return (
    <Dialog.Root open={open} onOpenChange={value => { if (!value && !acting) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
        <Dialog.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[95dvh] w-full max-w-lg space-y-4 overflow-y-auto rounded-t-[20px] border bg-card p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:bottom-auto sm:left-1/2 sm:right-auto sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[20px]">
          <Dialog.Title className="font-display text-xl font-bold">{t(order.status === 'DISPATCHED' ? 'mp.orders.cancel' : 'mp.sui.reject')}</Dialog.Title>
          <Dialog.Description className="text-sm text-muted-foreground">{t('mp.orders.cancelPrompt')}</Dialog.Description>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label={t('mp.orders.cancelReason')}>
            {reasons.map(value => <Button key={value} variant={reason === value ? 'default' : 'outline'} aria-pressed={reason === value} className="min-h-11 h-auto whitespace-normal rounded-full px-3 py-2" onClick={() => setReason(value)}>{t(`mp.sui.reason.${value}`)}</Button>)}
          </div>
          <label className="block text-sm font-medium" htmlFor="supplier-reject-note">{t('mp.sui.optionalNote')}</label>
          <Textarea id="supplier-reject-note" value={note} onChange={event => setNote(event.target.value)} rows={3} maxLength={500} />
          {error && <p role="alert" className="text-sm text-destructive">{t('mp.sord.actionFailed')}</p>}
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" className="h-14 rounded-full" disabled={acting} onClick={onClose}>{t('common.cancel')}</Button>
            <Button variant="destructive" className="h-14 rounded-full" disabled={!reason || decisionBlocked(online, acting, failed)} onClick={() => void submit()}>{acting && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}{t('mp.sui.confirmReject')}</Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function DecisionPrompt({ order, remaining }: { order: MarketplaceOrder; remaining: number }) {
  const { t, notificationSoundEnabled, setNotificationSoundEnabled, preferencesLoaded } = usePreferences();
  const { data, failed, online, acting, transition, reload } = useOrderData();
  const [rejecting, setRejecting] = useState(false);
  const [error, setError] = useState(false);
  const lines = data?.items.filter(line => line.order_id === order.id) ?? [];
  const collection = order.fulfilment_method === 'COLLECTION';
  const FulfilmentIcon = collection ? Store : Truck;
  useEffect(() => {
    if (!preferencesLoaded || !notificationSoundEnabled || rejecting) return;
    const alert = () => playNotificationSound('supplier');
    alert();
    const timer = window.setInterval(alert, 30000);
    return () => window.clearInterval(timer);
  }, [order.id, notificationSoundEnabled, rejecting, preferencesLoaded]);
  const accept = async () => {
    setError(false);
    if (await transition(order, 'ACCEPTED')) toast.success(t('mp.sord.advanced'));
    else setError(true);
  };
  return (
    <>
      <Dialog.Root open={!rejecting}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
          <Dialog.Content
            className="fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[95dvh] w-full max-w-lg space-y-4 overflow-y-auto rounded-t-[20px] border bg-card p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:bottom-auto sm:left-1/2 sm:right-auto sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[20px]"
            onEscapeKeyDown={event => event.preventDefault()}
            onPointerDownOutside={event => event.preventDefault()}
            onInteractOutside={event => event.preventDefault()}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 rounded-full bg-primary/10 px-3 py-2 text-sm font-semibold text-primary"><BellRing className="h-4 w-4" aria-hidden />{t('mp.sui.paidOrder')}</span>
              <Button variant="ghost" size="icon" className="h-11 w-11 rounded-full" aria-label={t(notificationSoundEnabled ? 'mp.sui.mute' : 'mp.sui.unmute')} onClick={() => {
                if (!notificationSoundEnabled) void unlockNotificationSound();
                void setNotificationSoundEnabled(!notificationSoundEnabled).catch(() => toast.error(t('mp.sui.soundFailed')));
              }}>{notificationSoundEnabled ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5" />}</Button>
            </div>
            <div>
              <Dialog.Title className="font-display text-2xl font-bold">{t('mp.sui.newOrder')}</Dialog.Title>
              <Dialog.Description className="mt-1 text-sm text-muted-foreground">{order.order_number} · {t('mp.sui.noExpiry')}</Dialog.Description>
              {remaining > 1 && <p className="mt-1 text-sm font-medium text-primary">{t('mp.sui.waitingCount', { count: remaining })}</p>}
            </div>
            <div className="rounded-[20px] bg-primary/10 p-4">
              <p className="text-sm text-muted-foreground">{t('mp.sord.yourEarnings')}</p>
              <p className="font-display text-3xl font-bold tabular-nums">{formatMoney(order.supplier_payable, order.currency)}</p>
            </div>
            <div className="space-y-2 rounded-[20px] border border-border p-4">
              {lines.slice(0, 3).map(line => <div key={line.id} className="flex justify-between gap-3 text-sm"><span>{line.product_name}</span><span className="shrink-0 font-semibold">× {line.quantity}</span></div>)}
              {lines.length > 3 && <p className="text-sm text-muted-foreground">{t('mp.sui.moreItems', { count: lines.length - 3 })}</p>}
              <div className="flex items-center gap-2 border-t border-border pt-3 text-sm"><FulfilmentIcon className="h-5 w-5 text-primary" aria-hidden />{t(collection ? 'mp.sui.collection' : 'mp.sui.delivery')}</div>
            </div>
            {(!online || failed) && <div role="status" className="space-y-2 text-sm text-muted-foreground">
              {t(!online ? 'mp.sui.offline' : 'mp.loadFailed')}
              {failed && <Button variant="outline" className="min-h-11 rounded-full" onClick={() => void reload()}>{t('mp.retry')}</Button>}
            </div>}
            {error && <p role="alert" className="text-sm text-destructive">{t('mp.sord.actionFailed')}</p>}
            <div className="grid grid-cols-2 gap-3">
              <Button variant="outline" className="h-14 rounded-full border-destructive text-destructive" disabled={decisionBlocked(online, acting, failed)} onClick={() => setRejecting(true)}>{t('mp.sui.reject')}</Button>
              <Button className="h-14 rounded-full" disabled={decisionBlocked(online, acting, failed)} onClick={() => void accept()}>{acting && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}{t('mp.sord.accept')}</Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <RejectOrderSheet order={order} open={rejecting} onClose={() => setRejecting(false)} />
    </>
  );
}

export function OrderDecision() {
  const { data } = useOrderData();
  const pending = pendingOrders(data?.orders ?? []);
  return pending[0] ? <DecisionPrompt key={pending[0].id} order={pending[0]} remaining={pending.length} /> : null;
}
