'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Loader2, AlertTriangle, Wallet, CheckCircle2, XCircle, Banknote, Clock,
  Phone, User, MapPin, ShieldCheck, ShieldAlert, Landmark,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { toast } from 'sonner';
import { usePreferences } from '@/lib/preferences-context';
import {
  fetchAdminSupplierPayoutQueue, processSupplierPayout, formatMoney, formatDate,
  type AdminSupplierPayoutQueueRow, type AdminSupplierPayoutStatus,
} from '@/lib/marketplace';
import { cn } from '@/lib/utils';
import { AdminMpesaWithdrawalQueue } from '@/components/marketplace/paystack-mpesa-withdrawals';
import { AdminPaystackSetupQueue } from '@/components/marketplace/paystack-split-setup';

/** Statuses that still need a decision from a reviewer. */
const OPEN_STATUSES: AdminSupplierPayoutStatus[] = ['PENDING', 'PROCESSING'];

function statusTone(status: AdminSupplierPayoutStatus): string {
  switch (status) {
    case 'PAID':
      return 'border-success/30 bg-success/5 text-success';
    case 'APPROVED':
      return 'border-primary/30 bg-primary/5 text-primary';
    case 'PENDING':
    case 'PROCESSING':
      return 'border-gold-500/30 bg-gold-50 text-gold-700';
    case 'FAILED':
    case 'REJECTED':
      return 'border-destructive/30 bg-destructive/5 text-destructive';
    default:
      return 'border-border bg-muted text-muted-foreground';
  }
}

function statusIcon(status: AdminSupplierPayoutStatus) {
  switch (status) {
    case 'PAID':
      return CheckCircle2;
    case 'APPROVED':
      return Banknote;
    case 'FAILED':
    case 'REJECTED':
      return XCircle;
    default:
      return Clock;
  }
}

function accountStatusTone(status: string | null): string {
  switch (status) {
    case 'VERIFIED':
      return 'border-success/30 bg-success/5 text-success';
    case 'REJECTED':
    case 'SUSPENDED':
      return 'border-destructive/30 bg-destructive/5 text-destructive';
    default:
      return 'border-gold-500/30 bg-gold-50 text-gold-700';
  }
}

/** How the money is being sent, in the reviewer's own words. */
function destinationSummary(row: AdminSupplierPayoutQueueRow): string {
  if (row.method === 'MOBILE_MONEY') {
    return [row.mobile_provider, row.mobile_number_masked].filter(Boolean).join(' · ');
  }
  return [
    row.bank_name,
    row.bank_branch,
    row.account_number_masked,
  ].filter(Boolean).join(' · ');
}

export function MarketplaceSupplierPayoutsTab() {
  const { t } = usePreferences();
  const [rows, setRows] = useState<AdminSupplierPayoutQueueRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<'OPEN' | 'ALL'>('OPEN');

  const [reviewing, setReviewing] = useState<AdminSupplierPayoutQueueRow | null>(null);
  const [adminNotes, setAdminNotes] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      setRows(await fetchAdminSupplierPayoutQueue());
    } catch {
      setFailed(true);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const openRows = rows.filter((r) => OPEN_STATUSES.includes(r.status));
  const visible = filter === 'OPEN' ? openRows : rows;
  const openTotal = openRows.reduce((sum, r) => sum + Number(r.amount ?? 0), 0);

  const openReview = (row: AdminSupplierPayoutQueueRow) => {
    setReviewing(row);
    setAdminNotes('');
  };

  const decide = async (status: 'APPROVED' | 'PAID' | 'FAILED' | 'REJECTED') => {
    if (!reviewing) return;
    setBusy(status);
    try {
      await processSupplierPayout({
        payoutId: reviewing.payout_id,
        status,
        adminNotes: adminNotes.trim() || null,
      });
      toast.success(t('mp.admin.supplierPayoutProcessed'));
      setReviewing(null);
      await load();
    } catch {
      toast.error(t('mp.admin.supplierPayoutProcessFailed'));
    }
    setBusy(null);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (failed) {
    return (
      <Card className="border-destructive/30 bg-destructive/5">
        <CardContent className="flex items-center gap-3 p-4">
          <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" />
          <p className="flex-1 text-sm text-destructive">{t('mp.loadFailed')}</p>
          <Button size="sm" variant="outline" onClick={load}>{t('mp.retry')}</Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <AdminPaystackSetupQueue />
      <AdminMpesaWithdrawalQueue />
      {openRows.length > 0 && (
        <Card className="border-gold-500/30 bg-gold-50">
          <CardContent className="flex flex-wrap items-center gap-3 p-4">
            <Clock className="h-5 w-5 shrink-0 text-gold-700" aria-hidden />
            <p className="flex-1 text-sm text-gold-900">
              <span className="font-semibold">{openRows.length}</span>{' '}
              {t('mp.admin.supplierPayoutsWaiting')}
            </p>
            <p className="font-display text-lg font-bold tabular-nums text-gold-900">
              {formatMoney(openTotal, openRows[0]?.currency ?? 'KES')}
            </p>
          </CardContent>
        </Card>
      )}

      <div className="flex gap-1 rounded-lg border border-border p-1">
        {(['OPEN', 'ALL'] as const).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={cn(
              'flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
              filter === key
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-muted'
            )}
          >
            {key === 'OPEN' ? t('mp.admin.supplierPayoutsOpenTab') : t('mp.admin.payoutsAllTab')}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
            <Wallet className="h-10 w-10 text-muted-foreground" aria-hidden />
            <p className="font-medium">{t('mp.admin.supplierPayoutsEmpty')}</p>
            <p className="max-w-sm text-sm text-muted-foreground">
              {t('mp.admin.supplierPayoutsEmptyHint')}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {visible.map((row) => {
            const StatusIcon = statusIcon(row.status);
            const canDecide = OPEN_STATUSES.includes(row.status);
            return (
              <Card key={row.payout_id}>
                <CardContent className="space-y-3 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium">{row.supplier_name}</p>
                      <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                        {(row.supplier_town || row.supplier_county) && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3 w-3 shrink-0" aria-hidden />
                            {[row.supplier_town, row.supplier_county].filter(Boolean).join(', ')}
                          </span>
                        )}
                        <span>
                          {t('mp.admin.payoutRequested')}: {formatDate(row.requested_at)}
                        </span>
                      </p>
                    </div>
                    <Badge variant="outline" className={cn('text-xs', statusTone(row.status))}>
                      <StatusIcon className="mr-1 h-3 w-3" aria-hidden />
                      {t(`mp.pay.payoutStatus.${row.status}`)}
                    </Badge>
                  </div>

                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="flex items-center gap-2 text-sm">
                      <Wallet className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      <span className="font-medium tabular-nums">
                        {formatMoney(row.amount, row.currency)}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        ({row.method === 'MOBILE_MONEY'
                          ? t('mp.drv.payoutMobileMoney')
                          : t('mp.drv.payoutBank')})
                      </span>
                    </div>
                    {row.supplier_phone && (
                      <div className="flex items-center gap-2 text-sm">
                        <Phone className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                        <span className="text-muted-foreground">{row.supplier_phone}</span>
                      </div>
                    )}
                  </div>

                  <div className="rounded-md border border-border bg-muted/30 p-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="flex items-center gap-1.5">
                        <User className="h-3 w-3 shrink-0" />
                        {row.account_holder_name ?? t('mp.admin.payoutAccountMissing')}
                      </p>
                      {row.account_status && (
                        <Badge
                          variant="outline"
                          className={cn('text-[11px]', accountStatusTone(row.account_status))}
                        >
                          {row.account_status === 'VERIFIED' ? (
                            <ShieldCheck className="mr-1 h-3 w-3" aria-hidden />
                          ) : (
                            <ShieldAlert className="mr-1 h-3 w-3" aria-hidden />
                          )}
                          {t(`mp.onb.payoutStatus.${row.account_status}`)}
                        </Badge>
                      )}
                    </div>
                    <p className="mt-1 flex items-center gap-1.5 text-muted-foreground">
                      <Landmark className="h-3 w-3 shrink-0" aria-hidden />
                      {destinationSummary(row) || t('mp.admin.payoutAccountMissing')}
                    </p>
                  </div>

                  {row.account_status !== 'VERIFIED' && (
                    <p className="rounded-md border border-gold-500/30 bg-gold-50 px-2.5 py-1.5 text-xs text-gold-900">
                      {t('mp.admin.supplierPayoutAccountUnverified')}
                    </p>
                  )}

                  {row.failure_reason && (
                    <p className="text-xs text-destructive">
                      {t('mp.admin.payoutNotes')}: {row.failure_reason}
                    </p>
                  )}

                  {canDecide && (
                    <div className="flex justify-end">
                      <Button size="sm" variant="outline" onClick={() => openReview(row)}>
                        {t('mp.admin.payoutReview')}
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={Boolean(reviewing)} onOpenChange={(open) => !open && setReviewing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('mp.admin.payoutReview')}</DialogTitle>
            <DialogDescription>
              {reviewing?.supplier_name} —{' '}
              {reviewing ? formatMoney(reviewing.amount, reviewing.currency) : ''}
            </DialogDescription>
          </DialogHeader>

          {reviewing && (
            <div className="space-y-3">
              <div className="rounded-lg border border-border bg-muted/30 p-3 text-sm">
                <p className="font-medium">{reviewing.account_holder_name ?? '—'}</p>
                <p className="mt-1 text-muted-foreground">{destinationSummary(reviewing) || '—'}</p>
                {reviewing.supplier_phone && (
                  <p className="mt-1 text-xs text-muted-foreground">{reviewing.supplier_phone}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="supplier-payout-notes">{t('mp.admin.payoutNotes')}</Label>
                <Textarea
                  id="supplier-payout-notes"
                  rows={3}
                  maxLength={500}
                  value={adminNotes}
                  onChange={(e) => setAdminNotes(e.target.value)}
                  placeholder={t('mp.admin.payoutNotesPlaceholder')}
                />
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="destructive" disabled={busy !== null} onClick={() => decide('REJECTED')}>
              {busy === 'REJECTED' && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              {t('mp.admin.payoutReject')}
            </Button>
            <Button variant="outline" disabled={busy !== null} onClick={() => decide('FAILED')}>
              {busy === 'FAILED' && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              {t('mp.admin.payoutMarkFailed')}
            </Button>
            <Button variant="outline" disabled={busy !== null} onClick={() => decide('APPROVED')}>
              {busy === 'APPROVED' && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              {t('mp.admin.payoutApprove')}
            </Button>
            <Button disabled={busy !== null} onClick={() => decide('PAID')}>
              {busy === 'PAID' && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              <CheckCircle2 className="mr-1.5 h-4 w-4" />
              {t('mp.admin.payoutMarkPaid')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default MarketplaceSupplierPayoutsTab;
