'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, AlertTriangle, Bell, BellOff, Mail, MessageSquare } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { usePreferences } from '@/lib/preferences-context';
import { timeout } from '@/components/driver/journey';
import { useSupplier } from '@/lib/use-supplier';
import { formatDate } from '@/lib/marketplace';
import { cn } from '@/lib/utils';

const ALERT_TYPES = [
  'ORDER_PAID',
  'LOW_STOCK',
  'OUT_OF_STOCK',
  'PAYOUT_PAID',
  'PAYOUT_FAILED',
  'PAYOUT_ACCOUNT_VERIFIED',
  'PAYOUT_ACCOUNT_REJECTED',
  'KYC_APPROVED',
  'KYC_REJECTED',
] as const;

type AlertType = (typeof ALERT_TYPES)[number];

type Preference = {
  event_type: AlertType;
  email_enabled: boolean;
  sms_enabled: boolean;
  is_customised: boolean;
};

type LogRow = {
  id: string;
  event_type: string;
  channel: 'SMS' | 'EMAIL';
  subject: string | null;
  body: string;
  status: 'QUEUED' | 'SENT' | 'SKIPPED' | 'FAILED';
  created_at: string;
};

function statusTone(status: LogRow['status']): string {
  switch (status) {
    case 'SENT':
      return 'border-success/30 text-success';
    case 'FAILED':
      return 'border-destructive/30 text-destructive';
    case 'SKIPPED':
      return 'border-border text-muted-foreground';
    default:
      return 'border-warning/30 text-warning';
  }
}

/**
 * What a supplier is told about, and how. Email is on by default for every alert and SMS
 * is opt-in, so a supplier who never visits this page still hears about everything that
 * matters. Each switch saves on the spot.
 */
export default function SupplierAlertsPage() {
  const { t } = usePreferences();
  const { supplier, loading: supplierLoading, reportError } = useSupplier();

  const [prefs, setPrefs] = useState<Preference[]>([]);
  const [log, setLog] = useState<LogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async (supplierId: string) => {
    setLoading(true);
    setFailed(false);
    try {
      const [prefRes, logRes] = await timeout(Promise.all([
        supabase.rpc('supplier_alert_preferences', { p_supplier_id: supplierId }),
        supabase.rpc('supplier_alert_log', { p_supplier_id: supplierId, p_limit: 20 }),
      ]));
      if (prefRes.error) throw prefRes.error;
      if (logRes.error) throw logRes.error;
      setPrefs((prefRes.data ?? []) as Preference[]);
      setLog((logRes.data ?? []) as LogRow[]);
    } catch (error) {
      reportError(error);
      setFailed(true);
    }
    setLoading(false);
  }, [reportError]);

  useEffect(() => {
    if (supplier) load(supplier.id);
    else setLoading(false);
  }, [supplier, load]);

  const canSms = !!supplier?.contact_phone;

  const toggle = async (row: Preference, channel: 'email' | 'sms', next: boolean) => {
    if (!supplier) return;
    const key = `${row.event_type}-${channel}`;
    const email = channel === 'email' ? next : row.email_enabled;
    const sms = channel === 'sms' ? next : row.sms_enabled;

    setBusy(key);
    setPrefs((prev) =>
      prev.map((p) =>
        p.event_type === row.event_type
          ? { ...p, email_enabled: email, sms_enabled: sms, is_customised: true }
          : p
      )
    );

    const { error } = await supabase.rpc('set_supplier_alert_preference', {
      p_supplier_id: supplier.id,
      p_event_type: row.event_type,
      p_email_enabled: email,
      p_sms_enabled: sms,
    });

    if (error) {
      reportError(error);
      toast.error(t('mp.alerts.saveFailed'));
      await load(supplier.id);
    } else {
      toast.success(t('mp.alerts.saved'));
    }
    setBusy(null);
  };

  if (supplierLoading || loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!supplier) {
    return (
      <Card className="mx-auto max-w-2xl">
        <CardContent className="py-12 text-center text-sm text-muted-foreground">
          {t('mp.sup.getStartedBody')}
        </CardContent>
      </Card>
    );
  }

  if (failed) {
    return (
      <Card className="mx-auto max-w-2xl border-destructive/30 bg-destructive/5">
        <CardContent className="flex items-center gap-3 p-4">
          <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" />
          <p className="flex-1 text-sm text-destructive">{t('mp.alerts.loadFailed')}</p>
          <Button size="sm" variant="outline" onClick={() => load(supplier.id)}>
            {t('mp.retry')}
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold">{t('mp.alerts.title')}</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">{t('mp.alerts.subtitle')}</p>
      </div>

      <Card className="border-primary/20 bg-primary/5">
        <CardContent className="flex items-start gap-3 p-4">
          <Bell className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
          <p className="text-sm text-muted-foreground">{t('mp.alerts.defaults')}</p>
        </CardContent>
      </Card>

      {!canSms && (
        <Card className="border-warning/30 bg-warning/5">
          <CardContent className="flex items-start gap-3 p-4">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
            <p className="text-sm text-muted-foreground">{t('mp.alerts.noPhone')}</p>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t('mp.alerts.title')}</CardTitle>
          <p className="text-xs text-muted-foreground">{t('mp.alerts.defaults')}</p>
        </CardHeader>
        <CardContent className="space-y-2">
          <div className="flex items-center justify-end gap-6 pr-1 text-xs font-medium text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <Mail className="h-3.5 w-3.5" aria-hidden />
              {t('mp.alerts.channel.EMAIL')}
            </span>
            <span className="flex items-center gap-1.5">
              <MessageSquare className="h-3.5 w-3.5" aria-hidden />
              {t('mp.alerts.channel.SMS')}
            </span>
          </div>

          <div className="divide-y divide-border">
            {prefs.map((row) => (
              <div
                key={row.event_type}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{t(`mp.alerts.event.${row.event_type}`)}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {t(`mp.alerts.event.${row.event_type}.hint`)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-6">
                  <span className="flex w-14 justify-center">
                    <Switch
                      checked={row.email_enabled}
                      disabled={busy === `${row.event_type}-email`}
                      onCheckedChange={(v) => toggle(row, 'email', v)}
                      aria-label={`${t(`mp.alerts.event.${row.event_type}`)} — ${t('mp.alerts.channel.EMAIL')}`}
                    />
                  </span>
                  <span className="flex w-14 justify-center">
                    <Switch
                      checked={row.sms_enabled}
                      disabled={!canSms || busy === `${row.event_type}-sms`}
                      onCheckedChange={(v) => toggle(row, 'sms', v)}
                      aria-label={`${t(`mp.alerts.event.${row.event_type}`)} — ${t('mp.alerts.channel.SMS')}`}
                    />
                  </span>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t('mp.alerts.historyTitle')}</CardTitle>
          <p className="text-xs text-muted-foreground">{t('mp.alerts.historyBody')}</p>
        </CardHeader>
        <CardContent>
          {log.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-10 text-center">
              <BellOff className="h-8 w-8 text-muted-foreground" aria-hidden />
              <p className="text-sm font-medium">{t('mp.alerts.historyEmpty')}</p>
              <p className="max-w-sm text-xs text-muted-foreground">
                {t('mp.alerts.historyEmptyHint')}
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {log.map((entry) => (
                <div key={entry.id} className="rounded-lg border border-border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-medium">
                      {t(`mp.alerts.event.${entry.event_type}`)}
                    </p>
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="text-[11px]">
                        {t(`mp.alerts.channel.${entry.channel}`)}
                      </Badge>
                      <Badge
                        variant="outline"
                        className={cn('text-[11px]', statusTone(entry.status))}
                      >
                        {t(`mp.alerts.status.${entry.status}`)}
                      </Badge>
                    </div>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">{entry.body}</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground/80">
                    {formatDate(entry.created_at)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

