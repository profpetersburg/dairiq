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
  requestQuote, acceptAndPay, pollOrder,
  type InsuranceApplication, type InsuranceQuote, type InsuranceEvent,
  formatEventLabel, fetchApplicationAnimals,
  type InsuranceAnimal,
} from '@/lib/insurance';
import { ApplicationForm } from '@/components/insurance/application-form';
import { DocumentsSection } from '@/components/insurance/documents-section';
import { PostIssuanceCases } from '@/components/insurance/post-issuance-cases';

type View = 'list' | 'disclosure' | 'new' | 'edit-draft' | 'detail';

const INSURANCE_PARTNER_DISCLOSURE_VERSION = '2026-12-14-v1';
type PartnerDisclosureAcknowledgement = { version: string; acceptedAt: string; userId: string | null };

export default function InsurancePage() {
  const { t } = usePreferences();
  const { farm } = useFarm();
  const [view, setView] = useState<View>('list');
  const [applications, setApplications] = useState<InsuranceApplication[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedApp, setSelectedApp] = useState<InsuranceApplication | null>(null);
  const [pendingDraft, setPendingDraft] = useState<InsuranceApplication | null>(null);
  const [disclosureAccepted, setDisclosureAccepted] = useState(false);
  const [disclosureAcknowledgement, setDisclosureAcknowledgement] = useState<PartnerDisclosureAcknowledgement | null>(null);

  const beginNewApplication = () => {
    setPendingDraft(null);
    setDisclosureAccepted(false);
    setDisclosureAcknowledgement(null);
    setView('disclosure');
  };

  const beginEditDraft = (application: InsuranceApplication) => {
    setPendingDraft(application);
    setDisclosureAccepted(false);
    setDisclosureAcknowledgement(null);
    setView('disclosure');
  };

  const continueAfterDisclosure = () => {
    if (!disclosureAccepted) return;
    setDisclosureAcknowledgement({
      version: INSURANCE_PARTNER_DISCLOSURE_VERSION,
      acceptedAt: new Date().toISOString(),
      userId: null,
    });
    if (pendingDraft) {
      setSelectedApp(pendingDraft);
      setView('edit-draft');
    } else {
      setView('new');
    }
  };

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

  if (view === 'disclosure') {
    return (
      <div className="max-w-3xl mx-auto space-y-5">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => { setView('list'); setPendingDraft(null); }}>
            <ArrowLeft className="h-4 w-4 mr-1" /> Back to insurance
          </Button>
        </div>
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-primary">Before you begin</p>
          <h1 className="font-display text-2xl font-bold mt-1">Who provides your livestock insurance?</h1>
          <p className="text-sm text-muted-foreground mt-2">Your application involves three separate organisations. Please read their roles carefully before proceeding.</p>
        </div>
        <Card><CardContent className="pt-5 space-y-4">
          <div className="space-y-1"><h2 className="font-semibold">DairiQ — Your digital platform</h2><p className="text-sm text-muted-foreground">DairiQ is operated by Ecodrops Group Technologies. It provides the platform through which you access the insurance service, enter your application details, provide authorised information and view application and policy updates. DairiQ provides initial assistance with platform-related questions. It does not decide whether your application is accepted, determine your insurance premium or decide claims.</p></div>
          <div className="border-t pt-4 space-y-1"><h2 className="font-semibold">Modela — Insurance technology and coordination</h2><p className="text-sm text-muted-foreground">Modela provides the technology connecting DairiQ with the insurer. It supports the application and document process, quotation and payment workflows, and communication of policy and servicing updates. Modela is not the insurer and does not make the final underwriting or claims decisions.</p></div>
          <div className="border-t pt-4 space-y-1"><h2 className="font-semibold">Geminia Insurance — Your insurer</h2><p className="text-sm text-muted-foreground">Geminia Insurance is the insurer for this livestock insurance product. It is responsible for assessing your application, determining eligibility and premiums, deciding whether to issue a policy, setting the policy terms and making decisions on claims, cancellations, endorsements and renewals.</p></div>
        </CardContent></Card>
        <Card><CardContent className="pt-5 space-y-3">
          <h2 className="font-semibold">Important information</h2>
          <ul className="list-disc pl-5 space-y-2 text-sm text-muted-foreground">
            <li>Submitting an application does not mean that insurance has been approved.</li>
            <li>Making a payment does not, by itself, mean that cover has started.</li>
            <li>Your cover only becomes active when the insurer has confirmed policy issuance and the policy status is confirmed as active.</li>
            <li>Claims and policy decisions are made by the insurer, not DairiQ.</li>
          </ul>
          <p className="text-xs text-muted-foreground">The actual policy wording, schedule, exclusions and insurer-confirmed status govern your insurance cover.</p>
          <p className="text-xs text-muted-foreground">When you submit an application, the information you provide will be used and shared with the relevant insurance partners to assess and administer your application, in accordance with the applicable privacy information and consents.</p>
        </CardContent></Card>
        <Card><CardContent className="pt-4 space-y-4">
          <label className="flex items-start gap-3 cursor-pointer">
            <Checkbox checked={disclosureAccepted} onCheckedChange={(checked) => setDisclosureAccepted(checked === true)} className="mt-0.5" />
            <span className="text-sm">I confirm that I have read and understood the roles of DairiQ, Modela and Geminia Insurance, and understand that DairiQ and Modela are not the insurer and that Geminia Insurance makes underwriting, policy and claims decisions.</span>
          </label>
          <Button className="w-full" disabled={!disclosureAccepted} onClick={continueAfterDisclosure}>I understand — continue to application <ChevronRight className="h-4 w-4 ml-1" /></Button>
        </CardContent></Card>
      </div>
    );
  }

  if (view === 'new') {
    return (
      <ApplicationForm
        partnerDisclosureAcknowledgement={disclosureAcknowledgement}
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
        partnerDisclosureAcknowledgement={disclosureAcknowledgement}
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
        <Button onClick={beginNewApplication}>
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
            <Button className="mt-4" onClick={beginNewApplication}>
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
                  beginEditDraft(app);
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
  const [certificateAnimals, setCertificateAnimals] = useState<InsuranceAnimal[]>([]);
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
    setCertificateAnimals(await fetchApplicationAnimals(application.id).catch((error) => { console.error('Could not load insurance animals for certificate:', error); return []; }));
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
      const shouldContinue =
        pendingLifecycleStatuses.includes(String(result.application_status || '').toUpperCase());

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
      toast.error((err as Error).message || t('insurance.paymentFailed'));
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

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const canRequestQuote =
    (app.status === 'SUBMITTED' || app.status === 'ADDITIONAL_INFO_REQUIRED') &&
    !app.quote_requested_at &&
    allDocsConfirmed &&
    app.proposal_signed &&
    !!app.unsigned_proposal_path;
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

      {isSyntheticSandboxOrder && !['issued', 'active'].includes(String(app.modela_status || '').toLowerCase()) && (
        <Card>
          <CardContent className="pt-4 space-y-1">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-primary shrink-0" />
              <p className="font-medium text-sm">Automatic Modela sandbox processing</p>
            </div>
            <p className="text-xs text-muted-foreground">
              After quote acceptance, payment confirmation, settlement and policy-issuance simulation progress automatically. DairiQ verifies each state with Modela before updating this application. Current Modela state: <span className="font-medium">{app.modela_status || 'pending'}</span>. No real payment is collected and no insurance cover is created.
            </p>
          </CardContent>
        </Card>
      )}

      {/* An accepted quote request remains in the valid UNDERWRITING state
          until GET /orders/{id} returns a persisted quote and pricing breakdown. */}
      {app.status === 'UNDERWRITING' && app.quote_requested_at && !quote && (
        <Card>
          <CardContent className="pt-4 space-y-1">
            <p className="text-sm font-medium">Quote request accepted by Modela</p>
            <p className="text-xs text-muted-foreground">
              DairiQ is checking the Modela order for its quote reference and full pricing breakdown. No quote or payment is available until Modela returns those details.
            </p>
          </CardContent>
        </Card>
      )}

      {/* Supporting documents — shown after submission, before quote request */}
      {showDocuments && (
        <DocumentsSection applicationId={app.id} application={app} farmName={farmName} onAllConfirmed={setAllDocsConfirmed} onApplicationUpdated={refreshApplication} />
      )}

      {/* Request quote — disabled until all 5 documents are confirmed */}
      {(canRequestQuote || (app.status === 'SUBMITTED' && !app.quote_requested_at && !allDocsConfirmed)) && (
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
              <span className="text-muted-foreground">Modela service fee (payable to Modela)</span>
              <span className="font-medium">KES {quote.modela_fee?.toLocaleString() || '—'}</span>
            </div>
            {(quote as InsuranceQuote & { partner_fee?: number | null }).partner_fee != null && (
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">DairiQ platform / partner fee (payable to DairiQ)</span>
                <span className="font-medium">KES {(quote as InsuranceQuote & { partner_fee?: number | null }).partner_fee?.toLocaleString()}</span>
              </div>
            )}
            <p className="text-xs text-muted-foreground">The premium is for the insurance cover. Any Modela service fee and DairiQ platform fee are shown separately above; the total payable includes the displayed amounts and applicable taxes.</p>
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
                  <span className="text-sm">{t('insurance.termsAccepted')} <span className="block text-xs text-muted-foreground mt-1">I also acknowledge the Modela fee and DairiQ partner fee included in the total above.</span></span>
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
        <SandboxCertificateCard application={app} farmName={farmName} quote={quote} events={events} animals={certificateAnimals} />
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
            <p className="text-xs text-muted-foreground">Insurer: Geminia Insurance. Policy wording, endorsements, cancellation and claims decisions remain with Geminia as the licensed risk-bearer.</p>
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

      <PostIssuanceCases applicationId={app.id} modelaStatus={app.modela_status} />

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


function SandboxCertificateCard({
  application, farmName, quote, events, animals,
}: {
  application: InsuranceApplication;
  farmName: string;
  quote: InsuranceQuote | null;
  events: InsuranceEvent[];
  animals: InsuranceAnimal[];
}) {
  const response = (application as InsuranceApplication & { modela_response?: Record<string, unknown> }).modela_response || {};
  const providerReference = String(response.policy_reference || response.policy_number || '');
  const state = String(application.modela_status || '').toLowerCase();

  const downloadCertificate = () => {
    const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
    const pageWidth = pdf.internal.pageSize.getWidth();
    const margin = 16;
    const contentWidth = pageWidth - margin * 2;
    let y = 18;
    const clean = (value: unknown): string => {
      if (value === null || value === undefined || value === '') return 'Not supplied';
      if (typeof value === 'boolean') return value ? 'Yes' : 'No';
      if (Array.isArray(value)) return value.length ? value.map((v) => String(v)).join(', ') : 'None recorded';
      if (typeof value === 'object') return JSON.stringify(value);
      return String(value);
    };
    const ensure = (height: number) => { if (y + height > 278) { pdf.addPage(); y = 18; } };
    const section = (heading: string) => {
      ensure(13);
      pdf.setFillColor(235, 242, 237);
      pdf.roundedRect(margin, y - 5, contentWidth, 9, 1.5, 1.5, 'F');
      pdf.setTextColor(15, 61, 46);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(10);
      pdf.text(heading, margin + 3, y + 1);
      y += 10;
    };
    const row = (label: string, value: unknown) => {
      const textValue = clean(value);
      pdf.setFontSize(8.5);
      pdf.setFont('helvetica', 'bold');
      const labelLines = pdf.splitTextToSize(label, 53);
      pdf.setFont('helvetica', 'normal');
      const valueLines = pdf.splitTextToSize(textValue, contentWidth - 62);
      const height = Math.max(6, Math.max(labelLines.length, valueLines.length) * 4 + 2);
      ensure(height);
      pdf.setTextColor(75, 85, 80);
      pdf.setFont('helvetica', 'bold');
      pdf.text(labelLines, margin, y);
      pdf.setTextColor(35, 45, 40);
      pdf.setFont('helvetica', 'normal');
      pdf.text(valueLines, margin + 62, y);
      y += height;
      pdf.setDrawColor(225, 231, 226);
      pdf.line(margin, y - 1, pageWidth - margin, y - 1);
    };
    const money = (value: unknown) => value === null || value === undefined || value === ''
      ? 'Not supplied' : 'KES ' + Number(value).toLocaleString('en-KE');

    pdf.setTextColor(15, 61, 46);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(19);
    pdf.text('DAIRIQ', margin, y);
    pdf.setFontSize(12);
    pdf.text('SANDBOX TEST RECORD', pageWidth - margin, y, { align: 'right' });
    y += 8;
    pdf.setTextColor(190, 35, 35);
    pdf.setFontSize(12);
    pdf.text('SANDBOX — NOT VALID FOR INSURANCE', pageWidth / 2, y, { align: 'center' });
    y += 6;
    pdf.setTextColor(70, 70, 70);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.text('Synthetic Modela lifecycle test artefact. This is not an insurance policy and does not evidence cover.', margin, y, { maxWidth: contentWidth });
    y += 8;

    section('TEST REFERENCES & MODELA RESPONSE');
    row('DairiQ application reference', application.application_reference);
    row('Modela sandbox order ID', application.modela_order_id);
    row('Synthetic policy reference returned by Modela', providerReference);
    row('Modela environment', response.environment);
    row('Synthetic flag', response.synthetic);
    row('Modela lifecycle state', state);
    row('Provider / insurer name', response.insurer_name || response.insurer);
    row('Provider issued timestamp', response.issued_at || response.policy_issued_at);
    row('Provider cover start', response.policy_start_date || response.cover_start);
    row('Provider cover end', response.policy_end_date || response.cover_end);
    row('Cover in force (provider response)', response.cover_in_force);

    const proposer = application.proposer || {};
    section('PROPOSER / POLICYHOLDER APPLICATION DATA');
    row('Name', proposer.name || proposer.full_name || proposer.proposer_name);
    row('KRA PIN', proposer.kra_pin);
    row('Postal address', proposer.postal_address);
    row('Email', proposer.email);
    row('Phone', proposer.phone);
    row('Group name', proposer.group_name);

    const farm = application.farm_details || {};
    section('FARM APPLICATION DATA');
    row('Farm location', farm.location || farmName);
    row('Years operating', farm.years_operating);
    row('Handling facilities', farm.handling_facilities);
    row('Farm manager', farm.manager_name);
    row('Manager phone', farm.manager_phone);

    section('LIVESTOCK SCHEDULE (' + animals.length + ' recorded)');
    if (!animals.length) row('Livestock records', 'No animal records were saved against this application.');
    animals.forEach((animal, index) => {
      row('Animal ' + (index + 1) + ' — reference / tag', clean(animal.reference) + ' / ' + clean(animal.tag));
      row('Animal ' + (index + 1) + ' — name / breed', clean(animal.name) + ' / ' + clean(animal.breed));
      row('Animal ' + (index + 1) + ' — age (months) / sex', clean(animal.age_months) + ' / ' + clean(animal.sex));
      row('Animal ' + (index + 1) + ' — declared value', money(animal.declared_value));
      row('Animal ' + (index + 1) + ' — recorded health status', animal.health_status);
    });

    const vet = application.veterinary || {};
    section('VETERINARY APPLICATION DATA');
    row('Veterinarian', vet.name);
    row('Address / clinic', vet.address);
    row('Phone', vet.phone);
    row('Last visit', vet.last_visit);
    row('Distance (km)', vet.distance_km);

    section('RISK DISCLOSURES RECORDED');
    Object.entries(application.risk_history || {}).forEach(([key, value]) => row(key.replace(/_/g, ' '), value));

    const cover = application.cover || {};
    section('REQUESTED COVER — NOT CONFIRMED COVER');
    row('Requested start date', cover.start || cover.start_date);
    row('Requested end date', cover.end || cover.end_date);
    row('Requested extensions', cover.extensions);

    section('QUOTE DATA SAVED IN DAIRIQ');
    row('Quote reference', quote?.quote_reference);
    row('Insurer premium', money(quote?.premium));
    row('Modela fee', money(quote?.modela_fee));
    row('DairiQ partner fee', money(quote?.partner_fee));
    row('Fee tax', money(quote?.fee_tax));
    row('Total payable', money(quote?.total_payable));
    row('Quote status', quote?.status);
    row('Quote expiry', quote?.quote_expiry);

    section('DECLARATION / ACCEPTANCE DATA');
    Object.entries(application.declarations || {}).forEach(([key, value]) => row(key.replace(/_/g, ' '), value));
    row('DairiQ proposal signed', application.proposal_signed);
    row('Signed by', application.signed_by_name);
    row('Signed at', application.signed_at);
    row('Signature method', application.signature_method);

    section('RECORDED LIFECYCLE EVENTS (' + events.length + ')');
    if (!events.length) row('Lifecycle events', 'No DairiQ event records are available for this application.');
    [...events].sort((a, b) => new Date(a.occurred_at).getTime() - new Date(b.occurred_at).getTime()).forEach((event, index) => {
      row('Event ' + (index + 1), event.event_type + ' — ' + (event.event_description || 'No description'));
      row('Event ' + (index + 1) + ' timestamp', event.occurred_at);
      row('Event ' + (index + 1) + ' Modela state', event.modela_status);
      if (event.event_data && Object.keys(event.event_data).length) row('Event ' + (index + 1) + ' provider data', event.event_data);
    });

    ensure(25);
    y += 3;
    pdf.setDrawColor(190, 35, 35);
    pdf.setLineWidth(0.8);
    pdf.roundedRect(margin, y, contentWidth, 18, 2, 2, 'S');
    pdf.setTextColor(190, 35, 35);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(11);
    pdf.text('NO REAL INSURANCE COVER IS IN FORCE', pageWidth / 2, y + 7, { align: 'center' });
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.5);
    pdf.text('Sandbox requests do not contact an insurer, move live funds or create cover. Do not use this document as evidence of insurance.', pageWidth / 2, y + 13, { align: 'center', maxWidth: contentWidth - 8 });
    y += 23;
    pdf.setTextColor(100, 100, 100);
    pdf.setFontSize(7);
    pdf.text('Generated by DairiQ for sandbox testing: ' + new Date().toISOString(), margin, Math.min(y, 287));
    pdf.save('DAIRIQ-SANDBOX-' + application.application_reference + '.pdf');
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2"><FileText className="h-4 w-4" />Sandbox test record</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 space-y-1">
          <p className="text-sm font-semibold text-destructive">SANDBOX — NOT VALID FOR INSURANCE</p>
          <p className="text-xs text-muted-foreground">This report combines DairiQ application records, saved quote data, recorded events and Modela response fields where available. Application data is not proof that Modela or an insurer accepted or covered it.</p>
        </div>
        <div className="grid grid-cols-2 gap-2 text-sm">
          <div><p className="text-xs text-muted-foreground">Modela state</p><p className="font-medium">{state || 'Not supplied'}</p></div>
          <div><p className="text-xs text-muted-foreground">Livestock records</p><p className="font-medium">{animals.length}</p></div>
          <div><p className="text-xs text-muted-foreground">Saved quote</p><p className="font-medium">{quote?.quote_reference || 'Not supplied'}</p></div>
          <div><p className="text-xs text-muted-foreground">Recorded events</p><p className="font-medium">{events.length}</p></div>
        </div>
        <Button variant="outline" className="w-full" onClick={downloadCertificate}><FileText className="h-4 w-4 mr-1.5" />Download sandbox test record (PDF)</Button>
      </CardContent>
    </Card>
  );
}