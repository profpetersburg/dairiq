import { WifiOff, Cloud, RefreshCw, ShieldCheck, Smartphone } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { landingT } from '@/lib/i18n/landing/dictionary';
import type { Language } from '@/lib/i18n/dictionary';

type TFn = (key: string, params?: Record<string, string | string[] | number>) => string;

export function OfflineSection({ lang }: { lang: Language }) {
  const t: TFn = (key, params) => landingT(lang, key, params as any);
  return (
    <section id="offline" className="relative overflow-hidden border-y border-border bg-muted/40 py-20 lg:py-28">
      <div className="pointer-events-none absolute inset-0 bg-dot-fade opacity-40" aria-hidden="true" />
      <div className="relative mx-auto max-w-shell px-4 sm:px-6 lg:px-8">
        <div className="grid items-center gap-12 lg:grid-cols-2">
          <div>
            <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-leaf-200 bg-leaf-50 px-4 py-1.5 text-sm font-medium text-leaf-700">
              <WifiOff className="h-4 w-4" aria-hidden="true" />
              {t('offline.badge')}
            </div>
            <h2 className="font-display text-3xl font-bold leading-tight tracking-tight text-balance sm:text-4xl">
              {t('offline.title')}
            </h2>
            <p className="mt-4 text-lg leading-relaxed text-muted-foreground text-pretty">
              {t('offline.subtitle')}
            </p>
            <p className="mt-4 text-lg leading-relaxed text-muted-foreground text-pretty">
              {t('offline.subtitle2')}
            </p>

            <div className="mt-8 grid gap-4 sm:grid-cols-2">
              <OfflineFeature icon={Smartphone} title={t('offline.feature.local.title')} detail={t('offline.feature.local.detail')} />
              <OfflineFeature icon={RefreshCw} title={t('offline.feature.sync.title')} detail={t('offline.feature.sync.detail')} />
              <OfflineFeature icon={ShieldCheck} title={t('offline.feature.audit.title')} detail={t('offline.feature.audit.detail')} />
              <OfflineFeature icon={Cloud} title={t('offline.feature.backup.title')} detail={t('offline.feature.backup.detail')} />
            </div>
          </div>

          <div className="relative">
            <div className="pointer-events-none absolute -inset-4 rounded-[2rem] bg-gradient-to-br from-brand-400/15 via-transparent to-leaf-400/10 blur-2xl" aria-hidden="true" />
            <Card className="relative p-6 shadow-float">
              <div className="mb-6 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                    <WifiOff className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <span className="font-display text-sm font-semibold">{t('offline.syncStatus')}</span>
                </div>
                <span className="flex items-center gap-1.5 text-xs font-medium text-leaf-700">
                  <span className="h-2 w-2 rounded-full bg-leaf-600 animate-pulse" aria-hidden="true" />
                  {t('offline.allSynced')}
                </span>
              </div>

              <div className="space-y-3">
                <SyncItem title={t('offline.sync.milk')} status="synced" detail={t('offline.sync.milkDetail')} t={t} />
                <SyncItem title={t('offline.sync.health')} status="synced" detail={t('offline.sync.healthDetail')} t={t} />
                <SyncItem title={t('offline.sync.breeding')} status="synced" detail={t('offline.sync.breedingDetail')} t={t} />
                <SyncItem title={t('offline.sync.feed')} status="syncing" detail={t('offline.sync.feedDetail')} t={t} />
                <SyncItem title={t('offline.sync.expense')} status="pending" detail={t('offline.sync.expenseDetail')} t={t} />
              </div>

              <div className="mt-6 border-t border-border pt-4">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>{t('offline.queued')}</span>
                  <span data-numeric>{t('offline.syncSummary')}</span>
                </div>
                <div
                  className="mt-2 h-2 overflow-hidden rounded-full bg-muted"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={83}
                  aria-label={t('offline.syncStatus')}
                >
                  <div className="h-full rounded-full bg-primary" style={{ width: '83%' }} />
                </div>
              </div>
            </Card>
          </div>
        </div>
      </div>
    </section>
  );
}

function OfflineFeature({ icon: Icon, title, detail }: { icon: React.ElementType; title: string; detail: string }) {
  return (
    <div className="flex items-start gap-3">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
        <Icon className="h-4 w-4" aria-hidden="true" />
      </div>
      <div>
        <p className="text-sm font-semibold">{title}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{detail}</p>
      </div>
    </div>
  );
}

function SyncItem({ title, status, detail, t }: { title: string; status: 'synced' | 'syncing' | 'pending'; detail: string; t: TFn }) {
  const statusConfig = {
    synced: { chip: 'border-leaf-200 bg-leaf-50 text-leaf-700', dot: 'bg-leaf-600', label: t('offline.status.synced') },
    syncing: { chip: 'border-info-500/25 bg-info-50 text-info-700', dot: 'bg-info-500', label: t('offline.status.syncing') },
    pending: { chip: 'border-border bg-muted text-muted-foreground', dot: 'bg-muted-foreground', label: t('offline.status.pending') },
  };
  const cfg = statusConfig[status];
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
      <div className="min-w-0">
        <p className="text-sm font-medium">{title}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{detail}</p>
      </div>
      <span className={`flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${cfg.chip}`}>
        <span className={`h-1.5 w-1.5 rounded-full ${cfg.dot}`} aria-hidden="true" />
        {cfg.label}
      </span>
    </div>
  );
}
