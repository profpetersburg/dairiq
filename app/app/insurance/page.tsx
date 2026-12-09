'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Umbrella, Loader2, Plus, ChevronRight, ArrowLeft, FileText, CheckCircle2,
  Clock, AlertCircle, Shield, RefreshCw, Phone, Save,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { supabase } from '@/lib/supabase';
import { useFarm } from '@/lib/farm-context';
import { usePreferences } from '@/lib/preferences-context';
import { toast } from 'sonner';
import { jsPDF } from 'jspdf';
import {
  requestQuote, acceptAndPay, pollOrder, advanceSandboxLifecycle,
  type InsuranceApplication, type InsuranceQuote, type InsuranceEvent,
  formatEventLabel,
} from '@/lib/insurance';
import { ApplicationForm } from '@/components/insurance/application-form';
import { DocumentsSection } from '@/components/insurance/documents-section';

type View = 'list' | 'new' | 'edit-draft' | 'detail';

export default function InsurancePage() {
  const { t } = usePreferences();
  const { farm } = useFarm();
  const [view, setView] = useState<View>('list');
  const [applications, setApplications] = useState<InsuranceApplication[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedApp, setSelectedApp] = useState<InsuranceApplication | null>(null);

  const loadApplications = useCallback(async () => {
    if (!farm) return;
    setLoading(true);
    const { data, error } = await supabase
      .from('insurance_applications')
      .select('*')
      .eq('farm_id', farm.id)
      .order('created_at', { ascending: false });
    if (error) {
      console.error('Insurance applications error:', error.message);
    }
    setApplications((data || []) as InsuranceApplication[]);
    setLoading(false);
  }, [farm]);

  useEffect(() => { if (farm) loadApplications(); }, [farm, loadApplications]);

  if (!farm) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <Umbrella className="h-12 w-12 text-muted-foreground mb-4" />
        <p className="text-muted-foreground">{t('shell.loading')}</p>
      </div>
    );
  }

  if (view === 'new') {
    return (
      <ApplicationForm
        farmId={farm.id}
        farmName={farm.name}
        farmLocation={farm.location || ''}
        onBack={() => setView('list')}
        onSubmitted={async (id) => {
          const { data } = await supabase.from('insurance_applications').select('*').eq('id', id).maybeSingle();
          if (data) setSelectedApp(data as InsuranceApplication);
          await loadApplications();
          setView(data ? 'detail' : 'list');
        }}
      />
    );
  }

  if (view === 'edit-draft' && selectedApp) {
    return (
      <ApplicationForm
        farmId={farm.id}
        farmName={farm.name}
        farmLocation={farm.location || ''}
        existingApplication={selectedApp}
        onBack={() => { setView('list'); loadApplications(); }}
        onSubmitted={async (id) => {
          const { data } = await supabase.from('insurance_applications').select('*').eq('id', id).maybeSingle();
          if (data) setSelectedApp(data as InsuranceApplication);
          await loadApplications();
          setView(data ? 'detail' : 'list');
        }}
      />
    );
  }

  if (view === 'detail' && selectedApp) {
    return <DetailView application={selectedApp} farmName={farm.name} onBack={() => { setView('list'); loadApplications(); }} />;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold">{t('insurance.title')}</h1>
          <p className="text-sm text-muted-foreground mt-0.5">{t('insurance.subtitle')}</p>
        </div>
        <Button onClick={() => setView('new')}>
          <Plus className="h-4 w-4 mr-1.5" />
          {t('insurance.newApplication')}
        </Button>
      </div>

      {loading ? (
        <div className="space-y-2">
          {[...Array(3)].map((_, i) => <div key={i} className="h-20 rounded-lg bg-muted animate-pulse" />)}
        </div>
      ) : applications.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <Umbrella className="h-10 w-10 text-muted-foreground mb-3" />
            <p className="text-muted-foreground">{t('insurance.noApplications')}</p>
            <Button className="mt-4" onClick={() => setView('new')}>
              <Plus className="h-4 w-4 mr-1.5" />
              {t('insurance.startApplication')}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {applications.map((app) => (
            <Card
              key={app.id}
              className="p-4 cursor-pointer hover:border-primary/30 transition-colors"
              onClick={() => {
                setSelectedApp(app);
                if (app.status === 'DRAFT') {
                  setView('edit-draft');
                } else {
                  setView('detail');
                }
              }}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium truncate">{app.application_reference}</p>
                  <div className="flex items-center gap-2 mt-1">
                    <StatusBadge status={app.status} t={t} sandbox={(app as InsuranceApplication & { modela_response?: Record<string, unknown> }).modela_response?.environment === 'sandbox' && (app as InsuranceApplication & { modela_response?: Record<string, unknown> }).modela_response?.synthetic === true} modelaStatus={app.modela_status} />
                    {app.status === 'DRAFT' ? (
                      <span className="text-xs text-primary flex items-center gap-1">
                        <Save className="h-3 w-3" />
                        {t('insurance.continueDraft')}
                      </span>
                    ) : app.submitted_at ? (
                      <span className="text-xs text-muted-foreground">
                        {new Date(app.submitted_at).toLocaleDateString()}
                      </span>
                    ) : null}
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

function StatusBadge({ status, t, sandbox = false, modelaStatus = null }: { status: string; t: (k: string) => string; sandbox?: boolean; modelaStatus?: string | null }) {
  const sandboxComplete = sandbox && ['issued', 'active'].includes(String(modelaStatus || '').toLowerCase());
  const tone = useMemo(() => {
    if (sandboxComplete) return 'outline';
    if (status === 'ACTIVE' || status === 'POLICY_ISSUED') return 'default';
    if (['CANCELLED', 'EXPIRED', 'PAYMENT_FAILED', 'DECLINED', 'REFUNDED'].includes(status)) return 'destructive';
    if (status === 'DRAFT') return 'secondary';
    return 'outline';
  }, [status, sandboxComplete]);

  const lifecycleLabels: Record<string, string> = {
    PAYMENT_INITIATED: "Payment collection in progress",
    PAYMENT_CONFIRMED: "Payment confirmed",
    SETTLEMENT_PENDING: "Settlement pending",
    POLICY_ISSUANCE_PENDING: "Policy issuance pending",
    POLICY_ISSUED: "Policy issued",
    PAYMENT_UNCERTAIN: "Payment status being checked",
    PAYMENT_FAILED: "Payment failed",
    REFUND_PENDING: "Refund pending",
    REFUNDED: "Refunded",
    REFERRED: "Referred for review",
  };

  return (
    <Badge variant={tone as 'default' | 'destructive' | 'secondary' | 'outline'} className="text-xs">
      {sandboxComplete ? 'Sandbox test completed' : lifecycleLabels[status] || t(`insurance.status.${status}`)}
    </Badge>
  );
}

// ---------------------------------------------------------------------------
// Application detail view (tracking, quote, payment, events)
// ---------------------------------------------------------------------------
function DetailView({ application, farmName, onBack }: { application: InsuranceApplication; farmName: string; onBack: () => void }) {
  const { t } = usePreferences();
  const [app, setApp] = useState(application);
  const sandboxResponse = (app as InsuranceApplication & { modela_response?: Record<string, unknown> }).modela_response;
  const isStagingBuild = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').includes('qggzkwovufvxcqyuxzla');
  const isSyntheticSandboxOrder =
    sandboxResponse?.environment === 'sandbox' &&
    sandboxResponse?.synthetic === true &&
    !!app.modela_order_id;
  const [quote, setQuote] = useState<InsuranceQuote | null>(null);
  const [events, setEvents] = useState<InsuranceEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [allDocsConfirmed, setAllDocsConfirmed] = useState(false);
  const [polling, setPolling] = useState(false);
  const [lastPolledAt, setLastPolledAt] = useState<Date | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelledRef = useRef(false);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    const [appRes, quoteRes, eventsRes] = await Promise.all([
      supabase.from('insurance_applications').select('*').eq('id', application.id).maybeSingle(),
      supabase.from('insurance_quotes').select('*').eq('application_id', application.id).order('created_at', { ascending: false }).limit(1).maybeSingle(),
      supabase.from('insurance_events').select('*').eq('application_id', application.id).order('occurred_at', { ascending: false }),
    ]);
    if (appRes.data) setApp(appRes.data as InsuranceApplication);
    if (quoteRes.data) setQuote(quoteRes.data as InsuranceQuote);
    if (eventsRes.data) setEvents(eventsRes.data as InsuranceEvent[]);
    setLoading(false);
  }, [application.id]);

  useEffect(() => { loadDetail(); }, [loadDetail]);

  // Refresh without unmounting the proposal preview during generation/signing.
  const refreshApplication = useCallback(async () => {
    const { data } = await supabase.from('insurance_applications').select('*').eq('id', application.id).maybeSingle();
    if (data) setApp(data as InsuranceApplication);
  }, [application.id]);

  // Automatic polling starts only after the farmer explicitly requests a quote.
  // A newly submitted application must remain still while the farmer generates
  // the proposal and uploads the supporting documents.
  const doPoll = useCallback(async () => {
    if (!app.modela_order_id || !app.quote_requested_at || !app.proposal_signed || !app.unsigned_proposal_path || cancelledRef.current) return;
    setPolling(true);
    try {
      const result = await pollOrder(app.id);
      if (cancelledRef.current) return;
      setLastPolledAt(new Date());
      setStatusMessage(result.status_message || null);
      await loadDetail();
      if (cancelledRef.current) return;

      // Determine if we should continue polling
      const pendingLifecycleStatuses = [
        'SUBMITTED', 'UNDERWRITING', 'PAYMENT_INITIATED', 'PAYMENT_CONFIRMED',
        'SETTLEMENT_PENDING', 'POLICY_ISSUANCE_PENDING', 'POLICY_ISSUED',
        'PAYMENT_UNCERTAIN', 'REFUND_PENDING',
      ];
      const isSyntheticPaymentWaiting =
        isSyntheticSandboxOrder &&
        String(result.modela_status || '').toLowerCase() === 'payment_pending';
      const shouldContinue =
        pendingLifecycleStatuses.includes(String(result.application_status || '').toUpperCase()) &&
        !isSyntheticPaymentWaiting;

      if (shouldContinue && result.poll_interval_ms > 0 && !cancelledRef.current) {
        pollTimerRef.current = setTimeout(() => { pollTimerRef.current = null; doPoll(); }, result.poll_interval_ms);
      }
    } catch (err) {
      if (cancelledRef.current) return;
      pollTimerRef.current = setTimeout(() => { pollTimerRef.current = null; doPoll(); }, 60000);
    } finally {
      // polling means an HTTP poll is in flight, not that a future timer exists.
      // Leaving it true between scheduled polls disables the sandbox advance action forever.
      setPolling(false);
    }
  }, [app.id, app.modela_order_id, isSyntheticSandboxOrder, loadDetail]);

  // Start polling only after a quote request has been recorded.
  // Cleans up on unmount or navigation: cancels the cancelled flag so
  // in-flight fetches and scheduled retries stop, and clears the timer.
  useEffect(() => {
    cancelledRef.current = false;
    const isQuoteProcessing =
      app.modela_order_id &&
      !!app.quote_requested_at &&
      !!app.unsigned_proposal_path &&
      app.proposal_signed &&
      ['SUBMITTED', 'UNDERWRITING', 'PAYMENT_INITIATED', 'PAYMENT_CONFIRMED', 'SETTLEMENT_PENDING', 'POLICY_ISSUANCE_PENDING', 'POLICY_ISSUED', 'PAYMENT_UNCERTAIN', 'REFUND_PENDING'].includes(app.status);
    const isUnderwriting = ['SUBMITTED', 'UNDERWRITING', 'PAYMENT_INITIATED', 'PAYMENT_CONFIRMED', 'SETTLEMENT_PENDING', 'POLICY_ISSUANCE_PENDING', 'PAYMENT_UNCERTAIN', 'REFUND_PENDING'].includes(app.status);

    if (isQuoteProcessing && !pollTimerRef.current) {
      doPoll();
    }

    return () => {
      cancelledRef.current = true;
      if (pollTimerRef.current) {
        clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [app.modela_order_id, app.quote_requested_at, app.status, doPoll]);

  const handleRequestQuote = async () => {
    setActionLoading('quote');
    try {
      await requestQuote(app.id);
      await loadDetail();
      toast.success(t('insurance.quoteRequested'));
    } catch (err) {
      toast.error((err as Error).message);
    }
    setActionLoading('');
  };

  const handlePay = async () => {
    if (!quote || !termsAccepted) return;
    setActionLoading('pay');
    try {
      await acceptAndPay(app.id, quote.total_payable || 0, true, true, quote.quote_reference || '');
      await loadDetail();
      toast.success(t('insurance.paymentInitiated'));
    } catch (err) {
      toast.error(t('insurance.paymentFailed'));
    }
    setActionLoading('');
  };

  const handleManualPoll = async () => {
    setActionLoading('status');
    try {
      await doPoll();
    } catch (err) {
      toast.error((err as Error).message);
    }
    setActionLoading('');
  };

  const sandboxNextStep = (() => {
    const transitions: Record<string, { nextState: string; label: string; stage: string }> = {
      payment_pending: { nextState: 'payment_received', label: 'Simulate payment received (sandbox)', stage: 'Payment confirmation' },
      payment_received: { nextState: 'settlement_pending', label: 'Advance to settlement pending (sandbox)', stage: 'Settlement' },
      settlement_pending: { nextState: 'issuance_pending', label: 'Advance to policy issuance pending (sandbox)', stage: 'Policy issuance' },
      issuance_pending: { nextState: 'issued', label: 'Simulate policy issued (sandbox)', stage: 'Policy issued' },
      issued: { nextState: 'active', label: 'Simulate policy active (sandbox)', stage: 'Activation' },
    };
    return transitions[String(app.modela_status || '').toLowerCase()] || null;
  })();

  const handleSandboxLifecycleAdvance = async () => {
    if (!isSyntheticSandboxOrder || !sandboxNextStep) return;
    const { nextState, label } = sandboxNextStep;
    const confirmed = window.confirm(
      `Synthetic Modela sandbox test: ${label}? This advances only the sandbox order. No real payment will be taken and no live insurance cover will be created.`
    );
    if (!confirmed) return;
    setActionLoading(`sandbox-${nextState}`);
    try {
      const result = await advanceSandboxLifecycle(app.id, nextState);
      if (result?.verified !== true && result?.already_at_requested_state !== true) {
        throw new Error(`Modela did not verify the ${nextState} state. DairiQ has not advanced the application.`);
      }
      await loadDetail();
      toast.success(`Modela sandbox state verified: ${nextState}. No live insurance cover was created.`);
    } catch (err) {
      toast.error((err as Error).message || `Could not advance the Modela sandbox order to ${nextState}.`);
    } finally {
      setActionLoading('');
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const canRequestQuote = (app.status === 'SUBMITTED' || app.status === 'UNDERWRITING' || app.status === 'ADDITIONAL_INFO_REQUIRED' || app.status === 'REJECTED' || app.status === 'FAILED') && allDocsConfirmed && app.proposal_signed && !!app.unsigned_proposal_path;
  const canAcceptQuote = app.status === 'QUOTATION_AVAILABLE' && quote;
  const canCheckStatus = !!app.modela_order_id && !!app.quote_requested_at && app.proposal_signed && !!app.unsigned_proposal_path && allDocsConfirmed;
  const showDocuments = app.status !== 'DRAFT' && app.modela_order_id !== null;
  const isUnderwriting = app.status === 'SUBMITTED' || app.status === 'UNDERWRITING';

  return (
    <div className="space-y-4 max-w-2xl mx-auto">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft className="h-4 w-4 mr-1" />
          {t('insurance.back')}
        </Button>
      </div>

      <Card>
        <CardContent className="pt-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-display text-lg font-bold">{app.application_reference}</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {new Date(app.created_at).toLocaleDateString()}
              </p>
            </div>
            <StatusBadge status={app.status} t={t} sandbox={isSyntheticSandboxOrder} modelaStatus={app.modela_status} />
          </div>

          {isSyntheticSandboxOrder && (
            <div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/5 px-3 py-2">
              <Shield className="h-4 w-4 text-warning shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-sm font-medium">Sandbox simulation only — no insurance cover</p>
                <p className="text-xs text-muted-foreground">
                  {['issued', 'active'].includes(String(app.modela_status || '').toLowerCase())
                    ? 'The Modela sandbox lifecycle has completed. This is not a real policy: no insurer was contacted, no live payment was collected and no cover is in force.'
                    : 'This is a synthetic Modela test order. It does not create a real policy or insurance cover.'}
                </p>
              </div>
            </div>
          )}

          {statusMessage && (
            <div className="flex items-start gap-2 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2">
              <Shield className="h-4 w-4 text-primary shrink-0 mt-0.5" />
              <p className="text-sm">{statusMessage}</p>
            </div>
          )}

          {app.additional_info_requested && Object.keys(app.additional_info_requested).length > 0 && (
            <div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/5 px-3 py-2">
              <AlertCircle className="h-4 w-4 text-warning shrink-0 mt-0.5" />
              <p className="text-sm">{JSON.stringify(app.additional_info_requested)}</p>
            </div>
          )}

          {/* Underwriting progress indicator */}
          {isUnderwriting && app.modela_order_id && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground rounded-lg bg-muted/50 px-3 py-2">
              {polling ? <Loader2 className="h-4 w-4 animate-spin text-primary" /> : <Clock className="h-4 w-4" />}
              <div className="flex-1">
                <p className="font-medium text-foreground">{t('insurance.underwritingInProgress')}</p>
                <p className="text-xs">
                  {polling
                    ? t('insurance.pollingActive')
                    : t('insurance.pollingPaused')}
                  {lastPolledAt && ` · ${t('insurance.lastChecked')}: ${lastPolledAt.toLocaleTimeString()}`}
                </p>
              </div>
            </div>
          )}

          {canCheckStatus && (
            <Button variant="outline" size="sm" onClick={handleManualPoll} disabled={!!actionLoading || polling}>
              {actionLoading === 'status' || polling ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5 mr-1" />}
              {actionLoading === 'status' || polling ? t('insurance.checkingStatus') : t('insurance.checkStatus')}
            </Button>
          )}
        </CardContent>
      </Card>

      {isSyntheticSandboxOrder && sandboxNextStep && (
        <Card>
          <CardContent className="pt-4 space-y-3">
            <div className="flex items-start gap-2">
              <Shield className="h-4 w-4 text-primary shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-medium text-sm">Modela sandbox lifecycle test</p>
                <p className="text-xs text-muted-foreground">
                  Current Modela state: <span className="font-medium">{app.modela_status}</span>. Next stage: {sandboxNextStep.stage}. Advance one stage at a time; each change is checked against Modela before DairiQ is updated. Sandbox testing never creates live insurance cover.
                </p>
              </div>
            </div>
            <Button
              onClick={handleSandboxLifecycleAdvance}
              disabled={!!actionLoading}
              className="w-full"
            >
              {actionLoading.startsWith('sandbox-') ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <CheckCircle2 className="h-4 w-4 mr-1.5" />}
              {actionLoading.startsWith('sandbox-') ? 'Verifying Modela sandbox state…' : sandboxNextStep.label}
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Quote section */}
      {app.status === 'QUOTE_PENDING' && (
        <Card>
          <CardContent className="pt-4">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              {t('insurance.requestingQuote')}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Supporting documents — shown after submission, before quote request */}
      {showDocuments && (
        <DocumentsSection applicationId={app.id} application={app} farmName={farmName} onAllConfirmed={setAllDocsConfirmed} onApplicationUpdated={refreshApplication} />
      )}

      {/* Request quote — disabled until all 5 documents are confirmed */}
      {(canRequestQuote || (app.status === 'SUBMITTED' && !allDocsConfirmed)) && app.status !== 'QUOTE_PENDING' && (
        <Card>
          <CardContent className="pt-4 space-y-2">
            {!allDocsConfirmed && (
              <p className="text-xs text-muted-foreground flex items-start gap-1.5">
                <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                Upload and confirm all five supporting documents above before requesting an insurer quote.
              </p>
            )}
            <Button onClick={handleRequestQuote} disabled={!!actionLoading || !allDocsConfirmed} className="w-full">
              {actionLoading === 'quote' ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <FileText className="h-4 w-4 mr-1.5" />}
              {actionLoading === 'quote' ? t('insurance.requestingQuote') : t('insurance.requestQuote')}
            </Button>
          </CardContent>
        </Card>
      )}

      {quote && quote.status === 'AVAILABLE' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('insurance.quoteAvailable')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {quote.quote_reference && (
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">{t('insurance.quoteReference')}</span>
                <span className="font-medium font-mono text-xs">{quote.quote_reference}</span>
              </div>
            )}
            {quote.insurer_name && (
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">{t('insurance.underwriter')}</span>
                <span className="font-medium">{quote.insurer_name}</span>
              </div>
            )}
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">{t('insurance.premium')}</span>
              <span className="font-medium">KES {quote.premium?.toLocaleString() || '—'}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">{t('insurance.modelaFee')}</span>
              <span className="font-medium">KES {quote.modela_fee?.toLocaleString() || '—'}</span>
            </div>
            {(quote as InsuranceQuote & { partner_fee?: number | null }).partner_fee != null && (
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">DairiQ partner fee</span>
                <span className="font-medium">KES {(quote as InsuranceQuote & { partner_fee?: number | null }).partner_fee?.toLocaleString()}</span>
              </div>
            )}
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">{t('insurance.feeTax')}</span>
              <span className="font-medium">KES {quote.fee_tax?.toLocaleString() || '—'}</span>
            </div>
            <div className="border-t pt-2 flex justify-between">
              <span className="font-medium">{t('insurance.totalPayable')}</span>
              <span className="font-bold text-lg">KES {quote.total_payable?.toLocaleString() || '—'}</span>
            </div>
            {quote.quote_expiry && (
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">{t('insurance.quoteExpiry')}</span>
                <span className="font-medium">{new Date(quote.quote_expiry).toLocaleDateString()}</span>
              </div>
            )}
            {Array.isArray(quote.exclusions) && quote.exclusions.length > 0 && (
              <div className="pt-2 space-y-1">
                <p className="text-sm font-medium">{t('insurance.exclusions')}</p>
                <ul className="text-xs text-muted-foreground space-y-1 pl-4 list-disc">
                  {quote.exclusions.map((exc: unknown, i: number) => (
                    <li key={i}>{typeof exc === 'string' ? exc : JSON.stringify(exc)}</li>
                  ))}
                </ul>
              </div>
            )}
            {quote.policy_conditions && Object.keys(quote.policy_conditions).length > 0 && (
              <div className="pt-2 space-y-1">
                <p className="text-sm font-medium">{t('insurance.conditions')}</p>
                <p className="text-xs text-muted-foreground">{JSON.stringify(quote.policy_conditions)}</p>
              </div>
            )}

            {canAcceptQuote && (
              <>
                <label className="flex items-start gap-2 pt-2">
                  <Checkbox checked={termsAccepted} onCheckedChange={(v) => setTermsAccepted(!!v)} />
                  <span className="text-sm">{t('insurance.termsAccepted')}</span>
                </label>
                <p className="text-xs text-muted-foreground flex items-center gap-1">
                  <Phone className="h-3 w-3" />
                  {t('insurance.mpesaPrompt')}
                </p>
                <Button
                  onClick={handlePay}
                  disabled={!termsAccepted || !!actionLoading}
                  className="w-full"
                >
                  {actionLoading === 'pay' ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <CheckCircle2 className="h-4 w-4 mr-1.5" />}
                  {actionLoading === 'pay' ? t('insurance.accepting') : t('insurance.acceptAndPay')}
                </Button>
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* Sandbox certificate: a clearly marked test artefact, never a live policy. */}
      {isStagingBuild && isSyntheticSandboxOrder && ['issued', 'active'].includes(String(app.modela_status || '').toLowerCase()) && (
        <SandboxCertificateCard application={app} farmName={farmName} />
      )}

      {/* Policy section */}
      {!isSyntheticSandboxOrder && app.policy_number && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Shield className="h-4 w-4 text-success" />
              {t('insurance.policyNumber')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">{t('insurance.policyNumber')}</span>
              <span className="font-medium">{app.policy_number}</span>
            </div>
            {app.policy_start_date && app.policy_end_date && (
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">{t('insurance.policyPeriod')}</span>
                <span className="font-medium">
                  {new Date(app.policy_start_date).toLocaleDateString()} — {new Date(app.policy_end_date).toLocaleDateString()}
                </span>
              </div>
            )}
            {app.policy_document_url && (
              <Button variant="outline" size="sm" className="w-full" onClick={() => window.open(app.policy_document_url!, '_blank')}>
                <FileText className="h-3.5 w-3.5 mr-1.5" />
                {t('insurance.downloadPolicy')}
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {/* Event history */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('insurance.eventHistory')}</CardTitle>
        </CardHeader>
        <CardContent>
          {events.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4 text-center">{t('insurance.noEvents')}</p>
          ) : (
            <div className="space-y-2">
              {events.map((evt) => (
                <div key={evt.id} className="flex items-start gap-2 text-sm">
                  <Clock className="h-3.5 w-3.5 text-muted-foreground shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="font-medium">{formatEventLabel(evt.event_type)}</p>
                    {evt.event_description && <p className="text-xs text-muted-foreground">{evt.event_description}</p>}
                    <p className="text-xs text-muted-foreground">{new Date(evt.occurred_at).toLocaleString()}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}


function SandboxCertificateCard({ application, farmName }: { application: InsuranceApplication; farmName: string }) {
  const response = (application as InsuranceApplication & { modela_response?: Record<string, unknown> }).modela_response || {};
  const providerReference = String(response.policy_reference || response.policy_number || '');
  const orderReference = application.modela_order_id || '';
  const issuedAt = String(response.issued_at || response.policy_issued_at || '');
  const coverStart = String(response.policy_start_date || response.cover_start || '');
  const coverEnd = String(response.policy_end_date || response.cover_end || '');
  const insurer = String(response.insurer_name || response.insurer || 'Synthetic insurer');
  const proposer = application.proposer || {};
  const farmerName = String(proposer.full_name || proposer.name || proposer.proposer_name || 'Not supplied');
  const state = String(application.modela_status || '').toLowerCase();

  const downloadCertificate = () => {
    const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
    const pageWidth = pdf.internal.pageSize.getWidth();
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(20);
    pdf.text('DAIRIQ — SANDBOX CERTIFICATE', 18, 24);
    pdf.setTextColor(190, 35, 35);
    pdf.setFontSize(15);
    pdf.text('SANDBOX — NOT VALID FOR INSURANCE', pageWidth / 2, 42, { align: 'center', angle: 0 });
    pdf.setTextColor(35, 45, 40);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(10);
    pdf.text('Synthetic Modela lifecycle test artefact. This document is not an insurance policy.', 18, 55, { maxWidth: pageWidth - 36 });
    const rows: Array<[string, string]> = [
      ['DairiQ application reference', application.application_reference],
      ['Modela sandbox order', orderReference || 'Not supplied'],
      ['Synthetic policy reference', providerReference || 'Not returned by Modela'],
      ['Farmer / proposer', farmerName],
      ['Farm', farmName],
      ['Provider', insurer],
      ['Modela sandbox state', state],
      ['Issued timestamp (provider)', issuedAt || 'Not supplied'],
      ['Cover start (provider)', coverStart || 'Not supplied'],
      ['Cover end (provider)', coverEnd || 'Not supplied'],
    ];
    let y = 72;
    pdf.setFontSize(10);
    for (const [label, value] of rows) {
      pdf.setFont('helvetica', 'bold');
      pdf.text(label, 18, y);
      pdf.setFont('helvetica', 'normal');
      const lines = pdf.splitTextToSize(value, 105);
      pdf.text(lines, 82, y);
      y += Math.max(8, lines.length * 5 + 2);
    }
    pdf.setTextColor(190, 35, 35);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(13);
    pdf.text('NO REAL INSURANCE COVER IS IN FORCE', pageWidth / 2, 250, { align: 'center' });
    pdf.setTextColor(70, 70, 70);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.text('No insurer was bound, no live premium was collected and this certificate must not be used as evidence of insurance.', 18, 260, { maxWidth: pageWidth - 36 });
    pdf.save(`DAIRIQ-SANDBOX-${application.application_reference}.pdf`);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <FileText className="h-4 w-4" />
          Sandbox certificate
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 space-y-1">
          <p className="text-sm font-semibold text-destructive">SANDBOX — NOT VALID FOR INSURANCE</p>
          <p className="text-xs text-muted-foreground">Modela has reached the synthetic “{state}” stage. This downloadable document is for testing the certificate experience only; it does not evidence insurance or active cover.</p>
        </div>
        <div className="flex justify-between gap-3 text-sm">
          <span className="text-muted-foreground">Synthetic policy reference</span>
          <span className="font-mono text-xs text-right">{providerReference || 'Not returned'}</span>
        </div>
        <div className="flex justify-between gap-3 text-sm">
          <span className="text-muted-foreground">Modela order</span>
          <span className="font-mono text-xs text-right">{orderReference || '—'}</span>
        </div>
        <Button variant="outline" className="w-full" onClick={downloadCertificate}>
          <FileText className="h-4 w-4 mr-1.5" />
          Download sandbox certificate (PDF)
        </Button>
      </CardContent>
    </Card>
  );
}

