'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Wallet, Loader2, ArrowDownToLine, CheckCircle2, Clock, XCircle, Banknote, AlertTriangle,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { toast } from 'sonner';
import { usePreferences } from '@/lib/preferences-context';
import {
  fetchDriverAvailableBalance, fetchDriverPayoutHistory, requestDriverPayout,
  formatMoney, formatDate,
  type DriverAvailableBalance, type DriverPayoutRequest, type DriverPayoutMethod,
} from '@/lib/marketplace';
import { cn } from '@/lib/utils';

const MOBILE_PROVIDERS = ['M-Pesa', 'Airtel Money', 'T-Kash'] as const;

function payoutStatusTone(status: DriverPayoutRequest['status']): string {
  switch (status) {
    case 'PAID':
      return 'border-success/30 bg-success/5 text-success';
    case 'APPROVED':
      return 'border-primary/30 bg-primary/5 text-primary';
    case 'PENDING':
      return 'border-gold-500/30 bg-gold-50 text-gold-700';
    case 'FAILED':
    case 'REJECTED':
      return 'border-destructive/30 bg-destructive/5 text-destructive';
    default:
      return 'border-border bg-muted text-muted-foreground';
  }
}

function payoutStatusIcon(status: DriverPayoutRequest['status']) {
  switch (status) {
    case 'PAID':
      return CheckCircle2;
    case 'APPROVED':
      return Banknote;
    case 'PENDING':
      return Clock;
    case 'FAILED':
    case 'REJECTED':
      return XCircle;
    default:
      return Clock;
  }
}

export function DriverPayoutRequest() {
  const { t } = usePreferences();

  const [balance, setBalance] = useState<DriverAvailableBalance | null>(null);
  const [payouts, setPayouts] = useState<DriverPayoutRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [dialogOpen, setDialogOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [method, setMethod] = useState<DriverPayoutMethod>('MOBILE_MONEY');
  const [amount, setAmount] = useState('');
  const [accountHolderName, setAccountHolderName] = useState('');
  const [mobileProvider, setMobileProvider] = useState<string>('M-Pesa');
  const [mobileNumber, setMobileNumber] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankBranch, setBankBranch] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [formError, setFormError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [bal, hist] = await Promise.all([
        fetchDriverAvailableBalance(),
        fetchDriverPayoutHistory(20),
      ]);
      setBalance(bal);
      setPayouts(hist);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Your payout balance could not be loaded. Please refresh and try again.';
      setLoadError(message);
      setBalance(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const openDialog = () => {
    setAmount('');
    setAccountHolderName('');
    setMobileProvider('M-Pesa');
    setMobileNumber('');
    setBankName('');
    setBankBranch('');
    setAccountNumber('');
    setFormError('');
    setDialogOpen(true);
  };

  const submit = async () => {
    setFormError('');
    const parsedAmount = Number(amount);
    if (!parsedAmount || parsedAmount <= 0) {
      setFormError(t('mp.drv.payoutAmountInvalid'));
      return;
    }
    if (balance && parsedAmount > balance.available_balance) {
      setFormError(`Withdrawal amount is too high. You entered ${formatMoney(parsedAmount, currency)}, but your available balance is ${formatMoney(balance.available_balance, currency)}. Reduce the amount and try again.`);
      return;
    }
    if (!accountHolderName.trim() || accountHolderName.trim().length < 2) {
      setFormError(t('mp.drv.payoutHolderRequired'));
      return;
    }
    if (method === 'MOBILE_MONEY' && !mobileNumber.trim()) {
      setFormError(t('mp.drv.payoutMobileRequired'));
      return;
    }
    if (method === 'BANK' && (!bankName.trim() || !accountNumber.trim())) {
      setFormError(t('mp.drv.payoutBankRequired'));
      return;
    }

    setSubmitting(true);
    try {
      await requestDriverPayout({
        amount: parsedAmount,
        method,
        mobileProvider: method === 'MOBILE_MONEY' ? mobileProvider : null,
        mobileNumber: method === 'MOBILE_MONEY' ? mobileNumber.trim() : null,
        bankName: method === 'BANK' ? bankName.trim() : null,
        bankBranch: method === 'BANK' ? bankBranch.trim() : null,
        accountNumber: method === 'BANK' ? accountNumber.trim() : null,
        accountHolderName: accountHolderName.trim(),
      });
      toast.success(t('mp.drv.payoutRequested'));
      setDialogOpen(false);
      await load();
    } catch (err) {
      const rawMessage = err instanceof Error ? err.message : t('mp.drv.payoutFailed');
      const legacyBalanceError = rawMessage.match(/Requested amount ([0-9,.]+) exceeds your available balance of ([0-9,.]+)/i);
      setFormError(legacyBalanceError
        ? `Withdrawal amount is too high. You requested KES ${legacyBalanceError[1]}, but your available balance is KES ${legacyBalanceError[2]}. Reduce the amount and try again.`
        : rawMessage || t('mp.drv.payoutFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <Card>
        <CardContent className="flex items-center justify-center gap-2 py-10 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
          <span className="text-sm">{t('mp.drv.payoutLoading')}</span>
        </CardContent>
      </Card>
    );
  }

  const available = balance?.available_balance ?? 0;
  const currency = balance?.currency ?? 'KES';
  const canRequest = Boolean(balance) && available > 0 && !loadError;
  const amountExceedsBalance = amount.trim() !== '' && Number.isFinite(Number(amount)) && Number(amount) > available;

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="space-y-4 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <Wallet className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
              <div>
                <p className="text-sm font-medium">{t('mp.drv.payoutTitle')}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{t('mp.drv.payoutSubtitle')}</p>
              </div>
            </div>
            <Button size="sm" disabled={!canRequest} onClick={openDialog}>
              <ArrowDownToLine className="mr-1.5 h-3.5 w-3.5" />
              {t('mp.drv.requestPayout')}
            </Button>
          </div>

          {loadError && (
            <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive" role="alert">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span>Unable to load your current payout balance: {loadError}. Refresh the page before requesting a withdrawal.</span>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-border bg-muted/30 p-3">
              <p className="text-xs text-muted-foreground">{t('mp.drv.totalEarnings')}</p>
              <p className="mt-0.5 font-display text-lg font-bold tabular-nums">
                {formatMoney(balance?.total_earnings ?? 0, currency)}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-muted/30 p-3">
              <p className="text-xs text-muted-foreground">{t('mp.drv.pendingRequests')}</p>
              <p className="mt-0.5 font-display text-lg font-bold tabular-nums">
                {formatMoney(balance?.pending_requests ?? 0, currency)}
              </p>
            </div>
            <div className={cn(
              'rounded-lg border p-3',
              available > 0 ? 'border-success/30 bg-success/5' : 'border-border bg-muted/30'
            )}>
              <p className="text-xs text-muted-foreground">{t('mp.drv.availableBalance')}</p>
              <p className={cn(
                'mt-0.5 font-display text-lg font-bold tabular-nums',
                available > 0 && 'text-success'
              )}>
                {formatMoney(available, currency)}
              </p>
            </div>
          </div>

          {!canRequest && (
            <p className="text-xs text-muted-foreground">{t('mp.drv.payoutNoBalance')}</p>
          )}
        </CardContent>
      </Card>

      {payouts.length > 0 && (
        <Card>
          <CardContent className="space-y-2 p-4">
            <p className="text-sm font-medium">{t('mp.drv.payoutHistory')}</p>
            <div className="space-y-2">
              {payouts.map((p) => {
                const StatusIcon = payoutStatusIcon(p.status);
                return (
                  <div
                    key={p.request_id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3"
                  >
                    <div className="min-w-0">
                      <p className="font-medium tabular-nums">
                        {formatMoney(p.amount, p.currency)}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {formatDate(p.requested_at)}
                      </p>
                      {p.admin_notes && (
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {p.admin_notes}
                        </p>
                      )}
                    </div>
                    <Badge variant="outline" className={cn('text-xs', payoutStatusTone(p.status))}>
                      <StatusIcon className="mr-1 h-3 w-3" aria-hidden />
                      {t(`mp.drv.payoutStatus.${p.status}`)}
                    </Badge>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      <Dialog open={dialogOpen} onOpenChange={(open) => !open && setDialogOpen(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('mp.drv.requestPayout')}</DialogTitle>
            <DialogDescription>{t('mp.drv.payoutDialogDesc')}</DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {formError && (
              <p className="text-sm text-destructive" role="alert">{formError}</p>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="payout-amount">{t('mp.drv.payoutAmount')}</Label>
              <Input
                id="payout-amount"
                type="number"
                inputMode="decimal"
                min="0.01"
                step="0.01"
                placeholder={t('mp.drv.payoutAmountPlaceholder')}
                value={amount}
                aria-invalid={amountExceedsBalance || Boolean(formError)}
                onChange={(e) => { setAmount(e.target.value); setFormError(''); }}
              />
              {amountExceedsBalance && (
                <p className="text-sm text-destructive" role="alert">
                  This amount exceeds your available balance by {formatMoney(Number(amount) - available, currency)}. The maximum you can withdraw is {formatMoney(available, currency)}.
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                {t('mp.drv.availableBalance')}: {formatMoney(available, currency)}
              </p>
            </div>

            <div className="space-y-1.5">
              <Label>{t('mp.drv.payoutMethod')}</Label>
              <Select
                value={method}
                onValueChange={(v) => setMethod(v as DriverPayoutMethod)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="MOBILE_MONEY">{t('mp.drv.payoutMobileMoney')}</SelectItem>
                  <SelectItem value="BANK">{t('mp.drv.payoutBank')}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="payout-holder">{t('mp.drv.payoutHolderName')}</Label>
              <Input
                id="payout-holder"
                autoComplete="name"
                value={accountHolderName}
                onChange={(e) => setAccountHolderName(e.target.value)}
              />
            </div>

            {method === 'MOBILE_MONEY' && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="payout-provider">{t('mp.drv.payoutProvider')}</Label>
                  <Select value={mobileProvider} onValueChange={setMobileProvider}>
                    <SelectTrigger id="payout-provider">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {MOBILE_PROVIDERS.map((p) => (
                        <SelectItem key={p} value={p}>{p}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="payout-mobile">{t('mp.drv.payoutMobileNumber')}</Label>
                  <Input
                    id="payout-mobile"
                    inputMode="tel"
                    autoComplete="tel"
                    placeholder="07XX XXX XXX"
                    value={mobileNumber}
                    onChange={(e) => setMobileNumber(e.target.value)}
                  />
                </div>
              </div>
            )}

            {method === 'BANK' && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="payout-bank-name">{t('mp.drv.payoutBankName')}</Label>
                  <Input
                    id="payout-bank-name"
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="payout-bank-branch">{t('mp.drv.payoutBankBranch')}</Label>
                  <Input
                    id="payout-bank-branch"
                    value={bankBranch}
                    onChange={(e) => setBankBranch(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="payout-account">{t('mp.drv.payoutAccountNumber')}</Label>
                  <Input
                    id="payout-account"
                    inputMode="numeric"
                    value={accountNumber}
                    onChange={(e) => setAccountNumber(e.target.value)}
                  />
                </div>
              </div>
            )}
          </div>

          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              {t('mp.drv.payoutCancel')}
            </Button>
            <Button disabled={submitting || amountExceedsBalance || !balance} onClick={submit}>
              {submitting && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden />}
              {t('mp.drv.payoutSubmit')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
