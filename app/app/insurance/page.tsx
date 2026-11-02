'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Umbrella, Loader2, Plus, ChevronRight, ArrowLeft, FileText, CheckCircle2,
  Clock, AlertCircle, Shield, Upload, RefreshCw, Phone, XCircle,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { supabase } from '@/lib/supabase';
import { useFarm } from '@/lib/farm-context';
import { usePreferences } from '@/lib/preferences-context';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import {
  fetchProducts, createApplication, submitApplication, requestQuote,
  acceptAndPay, pollStatus, fetchEvents,
  type InsuranceProduct, type InsuranceApplication, type InsuranceQuote, type InsuranceEvent, type Animal,
} from '@/lib/insurance';

type View = 'list' | 'new' | 'detail';

export default function InsurancePage() {
  const { t } = usePreferences();
  const { farm } = useFarm();
  const router = useRouter();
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
    return <NewApplicationView farmId={farm.id} farmName={farm.name} onBack={() => setView('list')} onCreated={(id) => { setView('detail'); loadApplications(); }} />;
  }

  if (view === 'detail' && selectedApp) {
    return <DetailView application={selectedApp} onBack={() => { setView('list'); loadApplications(); }} />;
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
              onClick={() => { setSelectedApp(app); setView('detail'); }}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium truncate">{app.application_reference}</p>
                  <div className="flex items-center gap-2 mt-1">
                    <StatusBadge status={app.status} t={t} />
                    {app.submitted_at && (
                      <span className="text-xs text-muted-foreground">
                        {new Date(app.submitted_at).toLocaleDateString()}
                      </span>
                    )}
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
// New application form
// ---------------------------------------------------------------------------
function NewApplicationView({
  farmId, farmName, onBack, onCreated,
}: {
  farmId: string;
  farmName: string;
  onBack: () => void;
  onCreated: (id: string) => void;
}) {
  const { t } = usePreferences();
  const [products, setProducts] = useState<InsuranceProduct[]>([]);
  const [animals, setAnimals] = useState<Animal[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedProductId, setSelectedProductId] = useState('');
  const [selectedAnimalIds, setSelectedAnimalIds] = useState<string[]>([]);
  const [step, setStep] = useState(1);
  const [submitting, setSubmitting] = useState(false);

  // Form fields
  const [proposerName, setProposerName] = useState('');
  const [proposerPhone, setProposerPhone] = useState('');
  const [proposerEmail, setProposerEmail] = useState('');
  const [proposerId, setProposerId] = useState('');
  const [farmLocation, setFarmLocation] = useState('');
  const [vetName, setVetName] = useState('');
  const [vetContact, setVetContact] = useState('');
  const [coverType, setCoverType] = useState('death');
  const [sumInsured, setSumInsured] = useState('');
  const [declTruth, setDeclTruth] = useState(false);
  const [declConsent, setDeclConsent] = useState(false);

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const [prods, animalsRes] = await Promise.all([
          fetchProducts(),
          supabase.from('animals').select('id, tag, name, breed, sex, status, birth_date, weight, pregnant').eq('farm_id', farmId).order('tag'),
        ]);
        setProducts(prods);
        setAnimals(animalsRes.data as Animal[] || []);
      } catch (err) {
        toast.error(t('insurance.productsFailed'));
        console.error(err);
      }
      setLoading(false);
    })();
  }, [farmId, t]);

  const selectedProduct = products.find((p) => p.id === selectedProductId);

  const toggleAnimal = (id: string) => {
    setSelectedAnimalIds((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]);
  };

  const handleSubmit = async () => {
    if (!selectedProduct) { toast.error(t('insurance.selectProduct')); return; }
    if (selectedAnimalIds.length === 0) { toast.error(t('insurance.selectAtLeastOne')); return; }
    if (!declTruth || !declConsent) { toast.error(t('insurance.missingDeclarations')); return; }
    if (!proposerName || !proposerPhone || !proposerEmail) { toast.error(t('insurance.missingDeclarations')); return; }

    setSubmitting(true);
    try {
      const proposer = { name: proposerName, phone: proposerPhone, email: proposerEmail, id_number: proposerId };
      const farmDetails = { name: farmName, location: farmLocation };
      const veterinary = { name: vetName, contact: vetContact };
      const cover = { type: coverType, sum_insured: Number(sumInsured) || 0 };
      const declarations = { truth: declTruth, consent: declConsent, date: new Date().toISOString() };

      const id = await createApplication(
        farmId, selectedProduct.id, selectedProduct.modela_product_id,
        proposer, farmDetails, veterinary, cover, declarations,
        selectedAnimalIds, animals,
      );

      // Submit to Modela
      await submitApplication(id);
      toast.success(t('insurance.submitSuccess', { ref: '—' }));
      onCreated(id);
    } catch (err) {
      const msg = (err as Error).message;
      // Draft was still created — show the error but let them see it
      toast.error(`${t('insurance.submitFailed')} ${msg}`);
      onBack();
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-4 max-w-2xl mx-auto">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft className="h-4 w-4 mr-1" />
          {t('insurance.back')}
        </Button>
      </div>

      <div>
        <h1 className="font-display text-2xl font-bold">{t('insurance.newApplication')}</h1>
      </div>

      {/* Sandbox warning */}
      <SandboxWarning t={t} />

      {/* Step indicator */}
      <div className="flex items-center gap-2">
        {[1, 2, 3].map((s) => (
          <div key={s} className={cn(
            'h-1.5 flex-1 rounded-full transition-colors',
            s <= step ? 'bg-primary' : 'bg-muted',
          )} />
        ))}
      </div>

      {step === 1 && (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('insurance.selectProduct')}</CardTitle>
              <CardDescription>{t('insurance.selectProductHint')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {products.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('insurance.noProducts')}</p>
              ) : (
                products.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => setSelectedProductId(p.id)}
                    className={cn(
                      'w-full text-left rounded-lg border p-3 transition-colors',
                      selectedProductId === p.id ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50',
                    )}
                  >
                    <p className="font-medium text-sm">{p.name}</p>
                    {p.description && <p className="text-xs text-muted-foreground mt-0.5">{p.description}</p>}
                  </button>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('insurance.selectAnimals')}</CardTitle>
              <CardDescription>{t('insurance.selectAnimalsHint')}</CardDescription>
            </CardHeader>
            <CardContent>
              {animals.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('insurance.noAnimals')}</p>
              ) : (
                <div className="space-y-1.5">
                  {animals.map((a) => (
                    <label
                      key={a.id}
                      className={cn(
                        'flex items-center gap-3 rounded-lg border p-2.5 cursor-pointer transition-colors',
                        selectedAnimalIds.includes(a.id) ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50',
                      )}
                    >
                      <Checkbox
                        checked={selectedAnimalIds.includes(a.id)}
                        onCheckedChange={() => toggleAnimal(a.id)}
                      />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium">{a.tag}</p>
                        <p className="text-xs text-muted-foreground">
                          {a.breed || '—'} · {a.sex === 'F' ? 'Female' : a.sex === 'M' ? 'Male' : '—'}
                        </p>
                      </div>
                    </label>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <div className="flex justify-end">
            <Button
              disabled={!selectedProductId || selectedAnimalIds.length === 0}
              onClick={() => setStep(2)}
            >
              {t('common.save')}
              <ChevronRight className="h-4 w-4 ml-1" />
            </Button>
          </div>
        </>
      )}

      {step === 2 && (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('insurance.proposerDetails')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div>
                <Label htmlFor="prop-name">{t('insurance.proposerName')}</Label>
                <Input id="prop-name" value={proposerName} onChange={(e) => setProposerName(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="prop-phone">{t('insurance.proposerPhone')}</Label>
                <Input id="prop-phone" value={proposerPhone} onChange={(e) => setProposerPhone(e.target.value)} placeholder="0712 345 678" />
              </div>
              <div>
                <Label htmlFor="prop-email">{t('insurance.proposerEmail')}</Label>
                <Input id="prop-email" type="email" value={proposerEmail} onChange={(e) => setProposerEmail(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="prop-id">{t('insurance.proposerId')}</Label>
                <Input id="prop-id" value={proposerId} onChange={(e) => setProposerId(e.target.value)} />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('insurance.farmDetails')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div>
                <Label htmlFor="farm-loc">{t('insurance.farmLocation')}</Label>
                <Input id="farm-loc" value={farmLocation} onChange={(e) => setFarmLocation(e.target.value)} />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('insurance.veterinaryDetails')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div>
                <Label htmlFor="vet-name">{t('insurance.vetName')}</Label>
                <Input id="vet-name" value={vetName} onChange={(e) => setVetName(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="vet-contact">{t('insurance.vetContact')}</Label>
                <Input id="vet-contact" value={vetContact} onChange={(e) => setVetContact(e.target.value)} />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('insurance.coverDetails')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div>
                <Label htmlFor="cover-type">{t('insurance.coverType')}</Label>
                <Select value={coverType} onValueChange={setCoverType}>
                  <SelectTrigger id="cover-type"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="death">Death cover</SelectItem>
                    <SelectItem value="theft">Theft cover</SelectItem>
                    <SelectItem value="disease">Disease cover</SelectItem>
                    <SelectItem value="comprehensive">Comprehensive</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="sum-insured">{t('insurance.sumInsured')}</Label>
                <Input id="sum-insured" type="number" value={sumInsured} onChange={(e) => setSumInsured(e.target.value)} placeholder="0" />
              </div>
            </CardContent>
          </Card>

          <div className="flex justify-between">
            <Button variant="ghost" onClick={() => setStep(1)}>
              <ArrowLeft className="h-4 w-4 mr-1" />
              {t('insurance.back')}
            </Button>
            <Button disabled={!proposerName || !proposerPhone || !proposerEmail} onClick={() => setStep(3)}>
              {t('insurance.reviewAndSubmit')}
              <ChevronRight className="h-4 w-4 ml-1" />
            </Button>
          </div>
        </>
      )}

      {step === 3 && (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('insurance.reviewAndSubmit')}</CardTitle>
              <CardDescription>{t('insurance.reviewHint')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <ReviewSection label={t('insurance.selectProduct')} value={selectedProduct?.name || '—'} />
              <ReviewSection label={t('insurance.proposerName')} value={proposerName} />
              <ReviewSection label={t('insurance.proposerPhone')} value={proposerPhone} />
              <ReviewSection label={t('insurance.proposerEmail')} value={proposerEmail} />
              <ReviewSection label={t('insurance.farmLocation')} value={farmLocation} />
              <ReviewSection label={t('insurance.vetName')} value={vetName} />
              <ReviewSection label={t('insurance.selectAnimals')} value={`${selectedAnimalIds.length} animal(s)`} />
              <ReviewSection label={t('insurance.sumInsured')} value={sumInsured ? `KES ${Number(sumInsured).toLocaleString()}` : '—'} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('insurance.declarations')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <label className="flex items-start gap-2">
                <Checkbox checked={declTruth} onCheckedChange={(v) => setDeclTruth(!!v)} />
                <span className="text-sm">{t('insurance.declarationTruth')}</span>
              </label>
              <label className="flex items-start gap-2">
                <Checkbox checked={declConsent} onCheckedChange={(v) => setDeclConsent(!!v)} />
                <span className="text-sm">{t('insurance.declarationConsent')}</span>
              </label>
            </CardContent>
          </Card>

          <div className="flex justify-between">
            <Button variant="ghost" onClick={() => setStep(2)}>
              <ArrowLeft className="h-4 w-4 mr-1" />
              {t('insurance.back')}
            </Button>
            <Button
              disabled={submitting || !declTruth || !declConsent}
              onClick={handleSubmit}
            >
              {submitting ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Shield className="h-4 w-4 mr-1.5" />}
              {submitting ? t('insurance.submitting') : t('insurance.submit')}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

function ReviewSection({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 text-sm">
      <span className="text-muted-foreground shrink-0">{label}</span>
      <span className="font-medium text-right">{value}</span>
    </div>
  );
}

function SandboxWarning({ t }: { t: (k: string) => string }) {
  const [isSandbox, setIsSandbox] = useState(false);
  useEffect(() => {
    // Products from sandbox have "Mock" in the name
    (async () => {
      try {
        const prods = await fetchProducts();
        if (prods.some((p) => p.name.includes('Mock'))) setIsSandbox(true);
      } catch { /* ignore */ }
    })();
  }, []);
  if (!isSandbox) return null;
  return (
    <div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/5 px-3 py-2">
      <AlertCircle className="h-4 w-4 text-warning shrink-0 mt-0.5" />
      <p className="text-xs text-muted-foreground">{t('insurance.sandboxWarning')}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Application detail view (tracking, quote, payment, events)
// ---------------------------------------------------------------------------
function DetailView({ application, onBack }: { application: InsuranceApplication; onBack: () => void }) {
  const { t } = usePreferences();
  const [app, setApp] = useState(application);
  const [quote, setQuote] = useState<InsuranceQuote | null>(null);
  const [events, setEvents] = useState<InsuranceEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);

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

  const handleRequestQuote = async () => {
    setActionLoading('quote');
    try {
      await requestQuote(app.id);
      await loadDetail();
      toast.success(t('insurance.quoteAvailable'));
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

  const handleCheckStatus = async () => {
    setActionLoading('status');
    try {
      await pollStatus(app.id);
      await fetchEvents(app.id);
      await loadDetail();
      toast.success(t('insurance.status'));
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

  const canRequestQuote = app.status === 'SUBMITTED' || app.status === 'UNDERWRITING' || app.status === 'ADDITIONAL_INFO_REQUIRED';
  const canAcceptQuote = app.status === 'QUOTATION_AVAILABLE' && quote;
  const canCheckStatus = app.modela_order_id !== null;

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

          {app.additional_info_requested && Object.keys(app.additional_info_requested).length > 0 && (
            <div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/5 px-3 py-2">
              <AlertCircle className="h-4 w-4 text-warning shrink-0 mt-0.5" />
              <p className="text-sm">{JSON.stringify(app.additional_info_requested)}</p>
            </div>
          )}

          {canCheckStatus && (
            <Button variant="outline" size="sm" onClick={handleCheckStatus} disabled={!!actionLoading}>
              {actionLoading === 'status' ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5 mr-1" />}
              {actionLoading === 'status' ? t('insurance.checkingStatus') : t('insurance.checkStatus')}
            </Button>
          )}
        </CardContent>
      </Card>

      {/* Quote section */}
      {canRequestQuote && (
        <Card>
          <CardContent className="pt-4">
            <Button onClick={handleRequestQuote} disabled={!!actionLoading} className="w-full">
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
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">{t('insurance.feeTax')}</span>
              <span className="font-medium">KES {quote.fee_tax?.toLocaleString() || '—'}</span>
            </div>
            <div className="border-t pt-2 flex justify-between">
              <span className="font-medium">{t('insurance.totalPayable')}</span>
              <span className="font-bold text-lg">KES {quote.total_payable?.toLocaleString() || '—'}</span>
            </div>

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
                    <p className="font-medium">{evt.event_type.replace(/_/g, ' ')}</p>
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
