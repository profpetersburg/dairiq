import { WifiOff, RefreshCw, CheckCircle2, Cloud, ShieldCheck, Smartphone } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { landingT } from '@/lib/i18n/landing/dictionary';
import type { Language } from '@/lib/i18n/dictionary';

type TFn = (key: string, params?: Record<string, string | string[] | number>) => string;

const steps = [
  { icon: Smartphone, titleKey: 'offline.step.1.title', bodyKey: 'offline.step.1.body' },
  { icon: RefreshCw, titleKey: 'offline.step.2.title', bodyKey: 'offline.step.2.body' },
  { icon: CheckCircle2, titleKey: 'offline.step.3.title', bodyKey: 'offline.step.3.body' },
];

export function OfflineSection({ lang }: { lang: Language }) {
  const t: TFn = (key, params) => landingT(lang, key, params as any);
  return (
    <section id="offline" className="relative overflow-hidden border-y border-border bg-muted/40 py-20 lg:py-28">
      <div className="pointer-events-none absolute inset-0 bg-dot-fade opacity-40" aria-hidden="true" />
      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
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
          <p className="mt-3 text-base leading-relaxed text-muted-foreground text-pretty">
            {t('offline.subtitle2')}
          </p>
        </div>

        <div className="mt-14 grid items-center gap-12 lg:grid-cols-2">
          <div>
            <div className="relative">
              <div
                className="absolute left-6 top-6 bottom-6 w-px bg-border lg:block"
                aria-hidden="true"
              />
              <ol className="space-y-8">
                {steps.map((step, idx) => (
                  <li key={step.titleKey} className="relative flex items-start gap-4">
                    <div className="relative z-10 flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-border bg-card shadow-hairline">
                      <step.icon className="h-5 w-5 text-primary" aria-hidden="true" />
                    </div>
                    <div className="pt-1.5">
                      <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        {idx + 1}
                      </div>
                      <p className="font-display text-base font-bold tracking-tight">
                        {t(step.titleKey)}
                      </p>
                      <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                        {t(step.bodyKey)}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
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

              <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 border-t border-border pt-4 text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-leaf-600" aria-hidden="true" />
                  {t('offline.status.synced')}
                </span>
                <span className="flex items-center gap-1.5">
                  <Cloud className="h-3.5 w-3.5 text-leaf-600" aria-hidden="true" />
                  {t('offline.allSynced')}
                </span>
              </div>
            </Card>
          </div>
        </div>
      </div>
    </section>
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
