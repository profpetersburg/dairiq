'use client';

import Link from 'next/link';
import { AlertTriangle, Loader2, Store, WifiOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { usePreferences } from '@/lib/preferences-context';

export function PortalLoading() {
  return <div className="flex justify-center py-20" aria-busy="true"><Loader2 className="h-7 w-7 animate-spin text-primary" aria-hidden /></div>;
}

export function PortalError({ retry, stale = false }: { retry: () => void; stale?: boolean }) {
  const { t } = usePreferences();
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-[20px] border border-destructive/40 bg-card p-4">
      <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{t('mp.loadFailed')}</p>
        {stale && <p className="text-sm text-muted-foreground">{t('mp.sui.stale')}</p>}
      </div>
      <Button variant="outline" className="min-h-11 rounded-full" onClick={retry}>{t('mp.retry')}</Button>
    </div>
  );
}

export function PortalOffline() {
  const { t } = usePreferences();
  return <div role="status" className="flex gap-2 rounded-xl border border-border bg-muted p-3 text-sm"><WifiOff className="h-5 w-5 shrink-0" aria-hidden />{t('mp.sui.offline')}</div>;
}

export function PortalOnboarding() {
  const { t } = usePreferences();
  return (
    <section className="mx-auto max-w-lg space-y-4 rounded-[20px] border border-border bg-card p-6 text-center">
      <Store className="mx-auto h-10 w-10 text-primary" aria-hidden />
      <h1 className="font-display text-xl font-bold">{t('mp.sup.getStartedTitle')}</h1>
      <p className="text-muted-foreground">{t('mp.sup.getStartedBody')}</p>
      <Button asChild className="min-h-11 rounded-full"><Link href="/app/supplier/onboarding">{t('mp.sup.startApplication')}</Link></Button>
    </section>
  );
}
