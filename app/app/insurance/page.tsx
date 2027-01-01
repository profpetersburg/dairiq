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
import { usePaymentProviders, providerEnabled, PAYMENT_METHODS_UNAVAILABLE } from '@/lib/use-payment-providers';
import { supabase } from '@/lib/supabase';
import { useFeatureAvailability } from '@/lib/feature-availability';
import { useFarm } from '@/lib/farm-context';
import { usePreferences } from '@/lib/preferences-context';
import { toast } from 'sonner';
import {
  requestQuote, acceptAndPay, pollOrder,
  type InsuranceApplication, type InsuranceQuote, type InsuranceEvent,
  formatEventLabel,
} from '@/lib/insurance';
import { ApplicationForm } from '@/components/insurance/application-form';
import { DocumentsSection } from '@/components/insurance/documents-section';
import { ProductionPostIssuanceCases } from '@/components/insurance/production-post-issuance-cases';

type View = 'list' | 'disclosure' | 'new' | 'edit-draft' | 'detail';

const INSURANCE_POLL_INTERVAL_MS = 12 * 60 * 60 * 1000;
const INSURANCE_POLL_ERROR_INTERVAL_MS = INSURANCE_POLL_INTERVAL_MS;

const INSURANCE_PARTNER_DISCLOSURE_VERSION = '2026-12-14-v1';
type PartnerDisclosureAcknowledgement = { version: string; acceptedAt: string; userId: string | null };

export default function InsurancePage() {
  const { t } = usePreferences();
  const { farm } = useFarm();
  const newApplicationsAvailable = useFeatureAvailability('insurance', true);
  const [view, setView] = useState<View>('list');
  const [applications, setApplications] = useState<InsuranceApplication[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedApp, setSelectedApp] = useState<InsuranceApplication | null>(null);
  const [pendingDraft, setPendingDraft] = useState<InsuranceApplication | null>(null);
  const [disclosureAccepted, setDisclosureAccepted] = useState(false);
  const [disclosureAcknowledgement, setDisclosureAcknowledgement] = useState<PartnerDisclosureAcknowledgement | null>(null);

  const beginNewApplication = () => {
    if (!newApplicationsAvailable) return;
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
    if (!disclosureAccepted || (!pendingDraft && !newApplicationsAvailable)) return;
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

  if (!newApplicationsAvailable && (view === 'new' || (view === 'disclosure' && !pendingDraft))) {
    return <Card><CardContent className="pt-6 space-y-3"><p>New insurance applications are temporarily unavailable. Existing applications and policies remain accessible.</p><Button onClick={() => setView('list')}>Back to insurance</Button></CardContent></Card>;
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
        onSubmitted={(id) => { setSelectedApp(null); setView('detail'); loadApplications(); }}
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
        onSubmitted={(id) => { setSelectedApp(null); setView('detail'); loadApplications(); }}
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
        {newApplicationsAvailable && <Button onClick={beginNewApplication}>
          <Plus className="h-4 w-4 mr-1.5" />
          {t('insurance.newApplication')}
        </Button>}
      </div>

      {!newApplicationsAvailable && <p role="status" className="text-sm text-muted-foreground">New insurance applications are temporarily unavailable. Existing applications and policies remain accessible.</p>}
      {loading ? (
        <div className="space-y-2">
          {[...Array(3)].map((_, i) => <div key={i} className="h-20 rounded-lg bg-muted animate-pulse" />)}
        </div>
      ) : applications.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <Umbrella className="h-10 w-10 text-muted-foreground mb-3" />
            <p className="text-muted-foreground">{t('insurance.noApplications')}</p>
            {newApplicationsAvailable && <Button className="mt-4" onClick={beginNewApplication}>
              <Plus className="h-4 w-4 mr-1.5" />
              {t('insurance.startApplication')}
            </Button>}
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
                    <StatusBadge status={app.status} t={t} />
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

function StatusBadge({ status, t }: { status: string; t: (k: string) => string }) {
  const tone = useMemo(() => {
    if (status === 'ACTIVE' || status === 'POLICY_ISSUED') return 'default';
    if (status === 'CANCELLED' || status === 'EXPIRED') return 'destructive';
    if (status === 'DRAFT') return 'secondary';
    return 'outline';
  }, [status]);

  return (
    <Badge variant={tone as 'default' | 'destructive' | 'secondary' | 'outline'} className="text-xs">
      {t(`insurance.status.${status}`)}
    </Badge>
  );
}

// ---------------------------------------------------------------------------
// Application detail view (tracking, quote, payment, events)
// ---------------------------------------------------------------------------
function DetailView({ application, farmName, onBack }: { application: InsuranceApplication; farmName: string; onBack: () => void }) {
  const { t } = usePreferences();
  const { settings: paymentProviders, loading: providersLoading } = usePaymentProviders();
  const mpesaEnabled = providerEnabled(paymentProviders, 'mpesa');
  const unavailableMessage = providersLoading ? 'Loading payment methods…' : paymentProviders ? 'Insurance premium payment requires M-Pesa, which is currently disabled.' : PAYMENT_METHODS_UNAVAILABLE;
  const [app, setApp] = useState(application);
  const [quote, setQuote] = useState<InsuranceQuote | null>(null);
  const [events, setEvents] = useState<InsuranceEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState('');
  const [feesAccepted, setFeesAccepted] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [allDocsConfirmed, setAllDocsConfirmed] = useState(false);
  const [polling, setPolling] = useState(false);
  const [lastPolledAt, setLastPolledAt] = useState<Date | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelledRef = useRef(false);
  const pollInFlightRef = useRef(false);
  const reschedulePollRef = useRef<(delay: number | null) => void>(() => {});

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

  // At most one automatic quote check per twelve hours, only while underwriting
  // and the detail page is visible. Manual checks remain available.
  const autoPollEnabled = !!app.modela_order_id &&
    (app.status === 'SUBMITTED' || app.status === 'UNDERWRITING');

  const doPoll = useCallback(async (manual = false): Promise<number | null> => {
    if (!app.modela_order_id || cancelledRef.current || pollInFlightRef.current) return null;
    pollInFlightRef.current = true;
    setPolling(true);
    try {
      const result = await pollOrder(app.id);
      if (cancelledRef.current) return null;
      setLastPolledAt(new Date());
      setStatusMessage(result.status_message || null);
      await loadDetail();
      if (cancelledRef.current) return null;

      // Only pending underwriting orders can schedule another automatic check.
      const shouldContinue = !result.quote_available &&
        (result.application_status === 'SUBMITTED' || result.application_status === 'UNDERWRITING') &&
        (result.carrier_request_status === 'queued' || result.carrier_request_status === 'sent');

      return shouldContinue && result.poll_interval_ms > 0
        ? Math.max(INSURANCE_POLL_INTERVAL_MS, result.poll_interval_ms)
        : null;
    } catch (err) {
      if (!cancelledRef.current && manual) {
        toast.error((err as Error).message);
      }
      return INSURANCE_POLL_ERROR_INTERVAL_MS;
    } finally {
      pollInFlightRef.current = false;
      if (!cancelledRef.current) setPolling(false);
    }
  }, [app.id, app.modela_order_id, loadDetail]);

  useEffect(() => {
    cancelledRef.current = false;
    return () => { cancelledRef.current = true; };
  }, []);

  useEffect(() => {
    if (!autoPollEnabled) return;
    let active = true;
    // Persist the automatic-check deadline across reloads, navigation and tabs
    // for this application. A storage restriction falls back to the page timer.
    const storageKey = `dairiq:insurance-quote-next-check:${app.id}`;
    const readDue = (): number | null => {
      try {
        const saved = window.localStorage.getItem(storageKey);
        const due = saved === null ? NaN : Number(saved);
        return Number.isFinite(due) && due > 0 ? due : null;
      } catch {
        return null;
      }
    };
    const rememberDue = (due: number) => {
      try { window.localStorage.setItem(storageKey, String(due)); } catch { /* private browsing */ }
    };
    const savedDue = readDue();
    let nextDue: number | null = savedDue ?? Date.now() + INSURANCE_POLL_INTERVAL_MS;
    if (savedDue === null) rememberDue(nextDue);
    const clearTimer = () => {
      if (pollTimerRef.current !== null) {
        clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
    const scheduleAtDeadline = () => {
      clearTimer();
      if (!active || nextDue === null || document.visibilityState !== 'visible') return;
      nextDue = Math.max(nextDue, readDue() ?? 0);
      pollTimerRef.current = setTimeout(async () => {
        pollTimerRef.current = null;
        if (!active || document.visibilityState !== 'visible') return;
        // Respect a check reserved by another tab, even if this timer was older.
        const sharedDue = readDue();
        if (sharedDue !== null && sharedDue > Date.now()) {
          nextDue = sharedDue;
          scheduleAtDeadline();
          return;
        }
        // A manual request already in flight will reset the timer itself.
        if (pollInFlightRef.current) return;
        // Reserve the next slot before requesting, including when it fails or the page closes.
        rememberDue(Date.now() + INSURANCE_POLL_INTERVAL_MS);
        const next = await doPoll();
        if (active) schedule(next);
      }, Math.max(0, nextDue - Date.now()));
    };
    const schedule = (delay: number | null) => {
      nextDue = delay === null ? null : Date.now() + delay;
      if (nextDue !== null) rememberDue(nextDue);
      scheduleAtDeadline();
    };
    const onVisibility = () => {
      clearTimer();
      if (document.visibilityState === 'visible' && !pollInFlightRef.current) scheduleAtDeadline();
    };

    reschedulePollRef.current = schedule;
    document.addEventListener('visibilitychange', onVisibility);
    scheduleAtDeadline();
    return () => {
      active = false;
      clearTimer();
      reschedulePollRef.current = () => {};
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [app.id, autoPollEnabled, doPoll]);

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
    if (!quote || !feesAccepted || !termsAccepted) return;
    if (!mpesaEnabled) { toast.error(unavailableMessage); return; }
    setActionLoading('pay');
    try {
      await acceptAndPay(app.id, quote.total_payable || 0, feesAccepted, termsAccepted, quote.quote_reference || '');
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
      const nextDelay = await doPoll(true);
      reschedulePollRef.current(nextDelay);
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

  const canRequestQuote = ['SUBMITTED', 'ADDITIONAL_INFO_REQUIRED', 'REJECTED', 'FAILED'].includes(app.status)
    && !app.payment_initiated_at && !app.payment_confirmed_at && allDocsConfirmed;
  const canAcceptQuote = app.status === 'QUOTATION_AVAILABLE' && quote?.status === 'AVAILABLE'
    && !app.payment_initiated_at && !app.payment_confirmed_at;
  const canCheckStatus = app.modela_order_id !== null;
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
            <StatusBadge status={app.status} t={t} />
          </div>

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
        <DocumentsSection applicationId={app.id} application={app} farmName={farmName} onAllConfirmed={setAllDocsConfirmed} />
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

      {quote && quote.status === 'PAID' && (
        <Card>
          <CardContent className="pt-4">
            <div className="flex items-start gap-2 text-sm">
              <CheckCircle2 className="h-4 w-4 text-success shrink-0 mt-0.5" />
              <div>
                <p className="font-medium">Quote payment confirmed</p>
                <p className="text-xs text-muted-foreground">This quote has been paid. No further quote request or payment is available for this application. To seek cover again after expiry, start a new insurance application.</p>
                {app.payment_confirmed_at && <p className="text-xs text-muted-foreground mt-1">Confirmed {new Date(app.payment_confirmed_at).toLocaleString()}</p>}
              </div>
            </div>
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
            {quote.partner_fee != null && (
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">DairiQ partner fee</span>
                <span className="font-medium">KES {quote.partner_fee.toLocaleString()}</span>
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
                  <Checkbox checked={feesAccepted} onCheckedChange={(v) => setFeesAccepted(!!v)} />
                  <span className="text-sm">I accept the quoted total, including the Modela fee and DairiQ partner fee.</span>
                </label>
                <label className="flex items-start gap-2">
                  <Checkbox checked={termsAccepted} onCheckedChange={(v) => setTermsAccepted(!!v)} />
                  <span className="text-sm">{t('insurance.termsAccepted')}</span>
                </label>
                {mpesaEnabled ? <><p className="text-xs text-muted-foreground flex items-center gap-1">
                  <Phone className="h-3 w-3" />
                  {t('insurance.mpesaPrompt')}
                </p>
                <Button
                  onClick={handlePay}
                  disabled={!feesAccepted || !termsAccepted || !!actionLoading}
                  className="w-full"
                >
                  {actionLoading === 'pay' ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <CheckCircle2 className="h-4 w-4 mr-1.5" />}
                  {actionLoading === 'pay' ? t('insurance.accepting') : t('insurance.acceptAndPay')}
                </Button></> : <p role="status" className="text-sm text-muted-foreground">{unavailableMessage}</p>}
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* Policy section */}
      {app.policy_number && (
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

      {['POLICY_ISSUED','ACTIVE','EXPIRED'].includes(String(app.status).toUpperCase()) && app.modela_order_id && (
        <ProductionPostIssuanceCases applicationId={app.id} />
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
