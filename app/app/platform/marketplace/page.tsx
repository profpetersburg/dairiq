'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Loader2, AlertTriangle, Percent, Users, History, ShieldCheck, FileText,
  CreditCard, Check, X, Ban, RotateCcw, BarChart3, Truck, Wallet, Headset,
  CalendarClock, BookOpen, Landmark,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { usePreferences } from '@/lib/preferences-context';
import { useFarm } from '@/lib/farm-context';
import {
  formatMoney, formatDate, kycDocumentUrl, supplierStatusTone,
  type Supplier, type KycDocument, type CommissionConfig, type AuditEvent,
  type PayoutAccount,
} from '@/lib/marketplace';
import { cn } from '@/lib/utils';
import MarketplaceFinanceTab from './finance-tab';
import MarketplaceReportsTab from './reports-tab';
import MarketplaceDriversTab from './drivers-tab';
import MarketplaceDisputesTab from './disputes-tab';
import MarketplaceSupportTab from './support-tab';
import MarketplaceSupportHoursTab from './support-hours-tab';
import MarketplaceKnowledgeBaseTab from './knowledge-base-tab';
import { MarketplacePayoutsTab } from './payouts-tab';
import { MarketplaceSupplierPayoutsTab } from './supplier-payouts-tab';
import DriverPricingTab from './driver-pricing-tab';
import { DeliveryCodeSettings } from './delivery-code-settings';

type Tab =
  | 'commission' | 'suppliers' | 'drivers' | 'finance'
  | 'disputes' | 'support' | 'support-hours' | 'support-kb'
  | 'reports' | 'payouts' | 'supplier-payouts' | 'driver-pricing';

type ConfigForm = {
  commission_pct: string;
  calculation_basis: string;
  rounding_mode: string;
  rounding_dp: string;
  min_order_value: string;
  max_commission_amount: string;
  refund_commission_policy: string;
  settlement_hold_days: string;
  reason: string;
};

const EMPTY_CONFIG: ConfigForm = {
  commission_pct: '',
  calculation_basis: 'PRODUCT_SUBTOTAL',
  rounding_mode: 'HALF_UP',
  rounding_dp: '2',
  min_order_value: '',
  max_commission_amount: '',
  refund_commission_policy: 'FULL_REVERSAL',
  settlement_hold_days: '7',
  reason: '',
};

export default function MarketplaceAdminPage() {
  const { t } = usePreferences();
  const { isMarketplaceAdmin, isSuperAdmin } = useFarm();
  const [tab, setTab] = useState<Tab>('commission');

  const [configs, setConfigs] = useState<CommissionConfig[]>([]);
  const [audit, setAudit] = useState<AuditEvent[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const [configForm, setConfigForm] = useState<ConfigForm>(EMPTY_CONFIG);
  const [savingConfig, setSavingConfig] = useState(false);
  const [configError, setConfigError] = useState('');

  const [reviewing, setReviewing] = useState<Supplier | null>(null);
  const [reviewDocs, setReviewDocs] = useState<KycDocument[]>([]);
  const [reviewAccount, setReviewAccount] = useState<PayoutAccount | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');
  const [decisionReason, setDecisionReason] = useState('');
  const [expiry, setExpiry] = useState('');
  const [deciding, setDeciding] = useState(false);

  const load = async () => {
    setLoading(true);
    setFailed(false);
    try {
      const [configRes, supplierRes, auditRes] = await Promise.all([
        supabase
          .from('marketplace_commission_configs')
          .select('*')
          .is('supplier_id', null)
          .order('effective_from', { ascending: false }),
        supabase.from('suppliers').select('*').order('created_at', { ascending: false }),
        supabase
          .from('marketplace_audit_events')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(50),
      ]);
      if (configRes.error || supplierRes.error) throw configRes.error ?? supplierRes.error;
      setConfigs((configRes.data ?? []) as CommissionConfig[]);
      setSuppliers((supplierRes.data ?? []) as Supplier[]);
      setAudit((auditRes.data ?? []) as AuditEvent[]);
    } catch {
      setFailed(true);
    }
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const activeConfig = useMemo(
    () => configs.find((c) => !c.effective_to) ?? configs[0] ?? null,
    [configs]
  );

  useEffect(() => {
    if (!activeConfig) return;
    setConfigForm({
      commission_pct: String(activeConfig.commission_pct),
      calculation_basis: activeConfig.calculation_basis,
      rounding_mode: activeConfig.rounding_mode,
      rounding_dp: String(activeConfig.rounding_dp),
      min_order_value:
        activeConfig.min_order_value != null ? String(activeConfig.min_order_value) : '',
      max_commission_amount:
        activeConfig.max_commission_amount != null
          ? String(activeConfig.max_commission_amount)
          : '',
      refund_commission_policy: activeConfig.refund_commission_policy,
      settlement_hold_days: String(activeConfig.settlement_hold_days),
      reason: '',
    });
  }, [activeConfig]);

  const openReview = async (supplier: Supplier) => {
    setReviewing(supplier);
    setReviewNotes('');
    setDecisionReason('');
    setExpiry('');
    setReviewDocs([]);
    setReviewAccount(null);
    const [docsRes, acctRes] = await Promise.all([
      supabase.from('supplier_kyc_documents').select('*').eq('supplier_id', supplier.id),
      supabase
        .from('supplier_payout_accounts')
        .select('*')
        .eq('supplier_id', supplier.id)
        .order('created_at', { ascending: false })
        .limit(1),
    ]);
    setReviewDocs((docsRes.data ?? []) as KycDocument[]);
    setReviewAccount(((acctRes.data ?? [])[0] ?? null) as PayoutAccount | null);
  };

  const saveConfig = async () => {
    setConfigError('');
    if (!configForm.reason.trim()) {
      setConfigError(t('mp.admin.reasonRequired'));
      return;
    }
    const pct = Number(configForm.commission_pct);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
      setConfigError(t('mp.onb.required'));
      return;
    }
    setSavingConfig(true);
    const { error } = await supabase.rpc('set_commission_config', {
      p_commission_pct: pct,
      p_calculation_basis: configForm.calculation_basis,
      p_currency: 'KES',
      p_rounding_mode: configForm.rounding_mode,
      p_rounding_dp: Number(configForm.rounding_dp) || 2,
      p_min_order_value: configForm.min_order_value ? Number(configForm.min_order_value) : null,
      p_max_commission_amount: configForm.max_commission_amount
        ? Number(configForm.max_commission_amount)
        : null,
      p_refund_commission_policy: configForm.refund_commission_policy,
      p_settlement_hold_days: Number(configForm.settlement_hold_days) || 0,
      p_reason: configForm.reason.trim(),
      p_effective_from: new Date().toISOString(),
    });
    setSavingConfig(false);
    if (error) {
      setConfigError(t('mp.admin.saveFailed'));
      return;
    }
    toast.success(t('mp.admin.saved'));
    await load();
  };

  const decideDocument = async (doc: KycDocument, status: 'APPROVED' | 'REJECTED') => {
    const { error } = await supabase.rpc('decide_kyc_document', {
      p_document_id: doc.id,
      p_status: status,
      p_notes: reviewNotes || null,
    });
    if (error) {
      toast.error(t('mp.admin.decisionFailed'));
      return;
    }
    toast.success(
      status === 'APPROVED' ? t('mp.admin.documentApproved') : t('mp.admin.documentRejected')
    );
    if (reviewing) await openReview(reviewing);
  };

  const decideAccount = async (status: 'VERIFIED' | 'REJECTED') => {
    if (!reviewAccount) return;
    const { error } = await supabase.rpc('verify_payout_account', {
      p_account_id: reviewAccount.id,
      p_status: status,
      p_reason: reviewNotes || null,
    });
    if (error) {
      toast.error(t('mp.admin.accountActionFailed'));
      return;
    }
    toast.success(
      status === 'VERIFIED' ? t('mp.admin.accountVerified') : t('mp.admin.accountRejected')
    );
    if (reviewing) await openReview(reviewing);
  };

  const decideSupplier = async (status: string) => {
    if (!reviewing) return;
    if (status === 'REJECTED' && !decisionReason.trim()) {
      toast.error(t('mp.admin.reasonRequired'));
      return;
    }
    setDeciding(true);
    const { error } = await supabase.rpc('review_supplier_kyc', {
      p_supplier_id: reviewing.id,
      p_status: status,
      p_reason: decisionReason.trim() || null,
      p_verification_expires_at: expiry ? new Date(expiry).toISOString() : null,
    });
    setDeciding(false);
    if (error) {
      toast.error(t('mp.admin.decisionFailed'));
      return;
    }
    toast.success(t('mp.admin.decisionSaved'));
    setReviewing(null);
    await load();
  };

  const openDocument = async (doc: KycDocument) => {
    const url = await kycDocumentUrl(doc.storage_path);
    if (!url) {
      toast.error(t('mp.admin.documentFailed'));
      return;
    }
    window.open(url, '_blank', 'noopener');
  };

  const filtered = useMemo(
    () =>
      statusFilter === 'ALL'
        ? suppliers
        : suppliers.filter((s) => s.status === statusFilter),
    [suppliers, statusFilter]
  );

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!isMarketplaceAdmin) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <ShieldCheck className="h-12 w-12 text-muted-foreground mb-4" />
        <p className="text-muted-foreground">{t('platform.accessRestricted')}</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold">{t('mp.admin.title')}</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">{t('mp.admin.subtitle')}</p>
        <div className="mt-3"><Link href="/app/platform/marketplace/refunds" className="inline-flex items-center rounded-md border border-border px-3 py-2 text-sm font-medium hover:bg-muted">Refunds &amp; Disputes</Link></div>
      </div>

      <div className="flex flex-wrap gap-1 rounded-lg border border-border p-1">
        {(['commission', 'suppliers', 'drivers', 'driver-pricing', 'finance', 'disputes', 'support', 'support-hours', 'support-kb', 'payouts', 'supplier-payouts', 'reports'] as Tab[]).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={cn(
              'flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
              tab === key
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-muted'
            )}
          >
            {key === 'commission' ? (
              <Percent className="h-3.5 w-3.5" />
            ) : key === 'suppliers' ? (
              <Users className="h-3.5 w-3.5" />
            ) : key === 'drivers' ? (
              <Truck className="h-3.5 w-3.5" />
            ) : key === 'driver-pricing' ? (
              <Wallet className="h-3.5 w-3.5" />
            ) : key === 'finance' ? (
              <RotateCcw className="h-3.5 w-3.5" />
            ) : key === 'disputes' ? (
              <AlertTriangle className="h-3.5 w-3.5" />
            ) : key === 'support' ? (
              <Headset className="h-3.5 w-3.5" />
            ) : key === 'support-hours' ? (
              <CalendarClock className="h-3.5 w-3.5" />
            ) : key === 'support-kb' ? (
              <BookOpen className="h-3.5 w-3.5" />
            ) : key === 'payouts' ? (
              <Wallet className="h-3.5 w-3.5" />
            ) : key === 'supplier-payouts' ? (
              <Landmark className="h-3.5 w-3.5" />
            ) : (
              <BarChart3 className="h-3.5 w-3.5" />
            )}
            {key === 'driver-pricing' ? 'Driver pricing' : t(
              key === 'commission'
                ? 'mp.admin.tabCommission'
                : key === 'suppliers'
                  ? 'mp.admin.tabSuppliers'
                  : key === 'drivers'
                    ? 'mp.dvr.tabDrivers'
                    : key === 'finance'
                      ? 'mp.fin.tabFinance'
                      : key === 'disputes'
                        ? 'mp.disputes.tab'
                        : key === 'support'
                          ? 'mp.support.inbox.tab'
                          : key === 'support-hours'
                            ? 'mp.support.hours.tab'
                            : key === 'support-kb'
                              ? 'mp.support.kb.tab'
                              : key === 'payouts'
                              ? 'mp.admin.tabDriverPayouts'
                              : key === 'supplier-payouts'
                                ? 'mp.admin.tabSupplierPayouts'
                                : 'mp.rep.tabReports'
            )}
          </button>
        ))}
      </div>

      {failed && (
        <Card className="border-destructive/30 bg-destructive/5">
          <CardContent className="flex items-center gap-3 p-4">
            <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" />
            <p className="flex-1 text-sm text-destructive">{t('mp.loadFailed')}</p>
            <Button size="sm" variant="outline" onClick={load}>{t('mp.retry')}</Button>
          </CardContent>
        </Card>
      )}

      {tab === 'commission' && (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('mp.admin.commissionTitle')}</CardTitle>
              <p className="text-sm text-muted-foreground">{t('mp.admin.commissionBody')}</p>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="c-pct">{t('mp.admin.commissionPct')}</Label>
                  <Input
                    id="c-pct"
                    inputMode="decimal"
                    value={configForm.commission_pct}
                    onChange={(e) => setConfigForm({ ...configForm, commission_pct: e.target.value })}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label>{t('mp.admin.calculationBasis')}</Label>
                  <Select
                    value={configForm.calculation_basis}
                    onValueChange={(v) => setConfigForm({ ...configForm, calculation_basis: v })}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="PRODUCT_SUBTOTAL">{t('mp.admin.basisProduct')}</SelectItem>
                      <SelectItem value="PRODUCT_SUBTOTAL_PLUS_DELIVERY">
                        {t('mp.admin.basisProductDelivery')}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="c-min">{t('mp.admin.minOrderValue')}</Label>
                  <Input
                    id="c-min"
                    inputMode="decimal"
                    value={configForm.min_order_value}
                    onChange={(e) => setConfigForm({ ...configForm, min_order_value: e.target.value })}
                    placeholder={t('mp.admin.noLimit')}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="c-max">{t('mp.admin.maxCommission')}</Label>
                  <Input
                    id="c-max"
                    inputMode="decimal"
                    value={configForm.max_commission_amount}
                    onChange={(e) =>
                      setConfigForm({ ...configForm, max_commission_amount: e.target.value })
                    }
                    placeholder={t('mp.admin.noLimit')}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label>{t('mp.admin.roundingMode')}</Label>
                  <Select
                    value={configForm.rounding_mode}
                    onValueChange={(v) => setConfigForm({ ...configForm, rounding_mode: v })}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {['HALF_UP', 'HALF_DOWN', 'FLOOR', 'CEIL'].map((m) => (
                        <SelectItem key={m} value={m}>{t(`mp.admin.rounding.${m}`)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="c-dp">{t('mp.admin.roundingDp')}</Label>
                  <Input
                    id="c-dp"
                    inputMode="numeric"
                    value={configForm.rounding_dp}
                    onChange={(e) => setConfigForm({ ...configForm, rounding_dp: e.target.value })}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label>{t('mp.admin.refundPolicy')}</Label>
                  <Select
                    value={configForm.refund_commission_policy}
                    onValueChange={(v) =>
                      setConfigForm({ ...configForm, refund_commission_policy: v })
                    }
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {['FULL_REVERSAL', 'NO_REVERSAL', 'PRO_RATA'].map((p) => (
                        <SelectItem key={p} value={p}>{t(`mp.admin.policy.${p}`)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="c-hold">{t('mp.admin.settlementHoldDays')}</Label>
                  <Input
                    id="c-hold"
                    inputMode="numeric"
                    value={configForm.settlement_hold_days}
                    onChange={(e) =>
                      setConfigForm({ ...configForm, settlement_hold_days: e.target.value })
                    }
                  />
                  <p className="text-xs text-muted-foreground">{t('mp.admin.settlementHoldHint')}</p>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="c-reason">{t('mp.admin.reason')}</Label>
                <Textarea
                  id="c-reason"
                  rows={2}
                  value={configForm.reason}
                  onChange={(e) => setConfigForm({ ...configForm, reason: e.target.value })}
                  placeholder={t('mp.admin.reasonPlaceholder')}
                />
              </div>

              {configError && (
                <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" />
                  <p className="text-xs text-destructive">{configError}</p>
                </div>
              )}

              <div className="flex justify-end">
                <Button onClick={saveConfig} disabled={savingConfig}>
                  {savingConfig && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {t('mp.admin.save')}
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <History className="h-4 w-4 text-muted-foreground" />
                {t('mp.admin.history')}
              </CardTitle>
              <p className="text-sm text-muted-foreground">{t('mp.admin.historyBody')}</p>
            </CardHeader>
            <CardContent>
              {configs.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  {t('mp.admin.noHistory')}
                </p>
              ) : (
                <div className="space-y-2">
                  {configs.map((c) => (
                    <div key={c.id} className="rounded-lg border border-border p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-medium">
                          {c.commission_pct}% · {t('mp.admin.defaultRate')}
                        </p>
                        <Badge variant="outline" className="text-xs">
                          {c.effective_to ? formatDate(c.effective_to) : formatDate(c.effective_from)}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {t('mp.admin.changedAt')}: {formatDate(c.created_at)}
                        {c.reason ? ` · ${c.reason}` : ''}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-muted-foreground" />
                {t('mp.admin.auditTitle')}
              </CardTitle>
              <p className="text-sm text-muted-foreground">{t('mp.admin.auditBody')}</p>
            </CardHeader>
            <CardContent>
              {audit.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  {t('mp.admin.noAudit')}
                </p>
              ) : (
                <div className="space-y-2">
                  {audit.map((event) => (
                    <div key={event.id} className="rounded-lg border border-border p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-medium">{event.action}</p>
                        <p className="text-xs text-muted-foreground">
                          {formatDate(event.created_at)}
                        </p>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {event.entity_type}
                        {event.reason ? ` · ${event.reason}` : ''}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}

      {tab === 'drivers' && <>{isSuperAdmin && <DeliveryCodeSettings />}<MarketplaceDriversTab /></>}
      {tab === 'driver-pricing' && <DriverPricingTab />}

      {tab === 'payouts' && <MarketplacePayoutsTab />}
      {tab === 'supplier-payouts' && <MarketplaceSupplierPayoutsTab />}

      {tab === 'finance' && <MarketplaceFinanceTab />}

      {tab === 'disputes' && <MarketplaceDisputesTab />}

      {tab === 'support' && <MarketplaceSupportTab />}

      {tab === 'support-hours' && <MarketplaceSupportHoursTab />}

      {tab === 'support-kb' && <MarketplaceKnowledgeBaseTab />}

      {tab === 'reports' && <MarketplaceReportsTab onNavigate={setTab} />}

      {tab === 'suppliers' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('mp.admin.suppliersTitle')}</CardTitle>
            <p className="text-sm text-muted-foreground">{t('mp.admin.suppliersBody')}</p>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="max-w-xs space-y-1.5">
              <Label>{t('mp.admin.filterStatus')}</Label>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">{t('mp.admin.allStatuses')}</SelectItem>
                  {['DRAFT', 'PENDING_VERIFICATION', 'APPROVED', 'REJECTED', 'SUSPENDED', 'EXPIRED'].map(
                    (s) => (
                      <SelectItem key={s} value={s}>{t(`mp.supStatus.${s}`)}</SelectItem>
                    )
                  )}
                </SelectContent>
              </Select>
            </div>

            {filtered.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                {t('mp.admin.noSuppliers')}
              </p>
            ) : (
              filtered.map((s) => (
                <div
                  key={s.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">
                      {s.trading_name || s.legal_name}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {t('mp.admin.registeredOn', { date: formatDate(s.created_at) })}
                      {s.county ? ` · ${s.county}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className={cn('text-xs', supplierStatusTone(s.status))}>
                      {t(`mp.supStatus.${s.status}`)}
                    </Badge>
                    <Button size="sm" variant="outline" onClick={() => openReview(s)}>
                      {t('mp.admin.reviewTitle')}
                    </Button>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {reviewing && (
        <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto sm:items-center">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setReviewing(null)} />
          <Card className="relative my-4 w-full max-w-2xl">
            <CardHeader>
              <CardTitle className="text-base">{t('mp.admin.reviewTitle')}</CardTitle>
              <p className="text-sm text-muted-foreground">
                {reviewing.trading_name || reviewing.legal_name}
              </p>
            </CardHeader>
            <CardContent className="max-h-[70vh] space-y-4 overflow-y-auto">
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  {t('mp.admin.businessDetails')}
                </p>
                <div className="mt-2 grid gap-1.5 text-sm sm:grid-cols-2">
                  <p>{t('mp.onb.supplierType')}: {t(`mp.onb.${reviewing.supplier_type === 'BUSINESS' ? 'business' : 'individual'}`)}</p>
                  <p>{t('mp.onb.legalName')}: {reviewing.legal_name}</p>
                  <p>{t('mp.onb.contactPerson')}: {reviewing.contact_person ?? t('mp.onb.notSet')}</p>
                  <p>{t('mp.onb.contactPhone')}: {reviewing.contact_phone ?? t('mp.onb.notSet')}</p>
                  <p>{t('mp.onb.contactEmail')}: {reviewing.contact_email ?? t('mp.onb.notSet')}</p>
                  <p>{t('mp.onb.registrationNumber')}: {reviewing.registration_number ?? t('mp.onb.notSet')}</p>
                  <p>{t('mp.onb.taxPin')}: {reviewing.tax_pin ?? t('mp.onb.notSet')}</p>
                  <p>{t('mp.onb.county')}: {reviewing.county ?? t('mp.onb.notSet')}</p>
                </div>
              </div>

              <div className="rounded-lg border border-border p-3">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  {t('mp.admin.documentsTitle')}
                </p>
                {reviewDocs.length === 0 ? (
                  <p className="mt-2 text-sm text-muted-foreground">{t('mp.admin.noDocuments')}</p>
                ) : (
                  <div className="mt-2 space-y-2">
                    {reviewDocs.map((doc) => (
                      <div key={doc.id} className="rounded-md border border-border p-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                            <span className="truncate text-sm">
                              {t(`mp.docType.${doc.document_type}`)}
                            </span>
                            <Badge
                              variant="outline"
                              className={cn(
                                'text-xs',
                                doc.status === 'APPROVED'
                                  ? 'border-success/20 text-success'
                                  : doc.status === 'REJECTED'
                                    ? 'border-destructive/20 text-destructive'
                                    : 'border-warning/20 text-warning'
                              )}
                            >
                              {t(`mp.docStatus.${doc.status}`)}
                            </Badge>
                          </div>
                          <div className="flex items-center gap-1">
                            <Button size="sm" variant="ghost" onClick={() => openDocument(doc)}>
                              {t('mp.admin.openDocument')}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-success"
                              onClick={() => decideDocument(doc, 'APPROVED')}
                            >
                              <Check className="h-4 w-4" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-destructive"
                              onClick={() => decideDocument(doc, 'REJECTED')}
                            >
                              <X className="h-4 w-4" />
                            </Button>
                          </div>
                        </div>
                        <p className="mt-1 truncate text-xs text-muted-foreground">{doc.file_name}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-border p-3">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  {t('mp.admin.payoutAccount')}
                </p>
                {reviewAccount ? (
                  <div className="mt-2 space-y-2">
                    <p className="text-sm font-medium">{reviewAccount.account_holder_name}</p>
                    <p className="text-xs text-muted-foreground">
                      {reviewAccount.method === 'BANK'
                        ? `${reviewAccount.bank_name ?? ''} · ${reviewAccount.account_number_masked ?? ''}`
                        : `${reviewAccount.mobile_provider ?? ''} · ${reviewAccount.mobile_number_masked ?? ''}`}
                    </p>
                    <div className="flex items-center gap-2">
                      <Badge
                        variant="outline"
                        className={cn(
                          'text-xs',
                          reviewAccount.status === 'VERIFIED'
                            ? 'border-success/20 text-success'
                            : reviewAccount.status === 'REJECTED'
                              ? 'border-destructive/20 text-destructive'
                              : 'border-warning/20 text-warning'
                        )}
                      >
                        {t(`mp.onb.payoutStatus.${reviewAccount.status}`)}
                      </Badge>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => decideAccount('VERIFIED')}
                        disabled={reviewAccount.status === 'VERIFIED'}
                      >
                        <CreditCard className="mr-1.5 h-3.5 w-3.5" />
                        {t('mp.admin.verifyAccount')}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-destructive"
                        onClick={() => decideAccount('REJECTED')}
                        disabled={reviewAccount.status === 'REJECTED'}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                ) : (
                  <p className="mt-2 text-sm text-muted-foreground">{t('mp.pay.accountMissing')}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="r-notes">{t('mp.admin.reviewNotes')}</Label>
                <Textarea
                  id="r-notes"
                  rows={2}
                  value={reviewNotes}
                  onChange={(e) => setReviewNotes(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="r-reason">{t('mp.admin.reviewReason')}</Label>
                <Textarea
                  id="r-reason"
                  rows={2}
                  value={decisionReason}
                  onChange={(e) => setDecisionReason(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="r-expiry">{t('mp.admin.expiry')}</Label>
                <Input
                  id="r-expiry"
                  type="date"
                  value={expiry}
                  onChange={(e) => setExpiry(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">{t('mp.admin.expiryHint')}</p>
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
                <Button onClick={() => decideSupplier('APPROVED')} disabled={deciding}>
                  {deciding && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  <Check className="mr-1.5 h-4 w-4" />
                  {t('mp.admin.approve')}
                </Button>
                <Button
                  variant="outline"
                  className="text-destructive"
                  onClick={() => decideSupplier('REJECTED')}
                  disabled={deciding}
                >
                  <X className="mr-1.5 h-4 w-4" />
                  {t('mp.admin.reject')}
                </Button>
                <Button
                  variant="outline"
                  className="text-destructive"
                  onClick={() => decideSupplier('SUSPENDED')}
                  disabled={deciding}
                >
                  <Ban className="mr-1.5 h-4 w-4" />
                  {t('mp.admin.suspend')}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => decideSupplier('APPROVED')}
                  disabled={deciding}
                >
                  <RotateCcw className="mr-1.5 h-4 w-4" />
                  {t('mp.admin.reinstate')}
                </Button>
                <div className="flex-1" />
                <Button variant="ghost" onClick={() => setReviewing(null)}>
                  {t('common.cancel')}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
