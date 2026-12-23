'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Loader2, AlertTriangle, Check, Upload, FileText, Trash2, Building2, User,
  CreditCard, ClipboardCheck, ArrowLeft, ArrowRight, ShieldCheck, Clock,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth-context';
import { usePreferences } from '@/lib/preferences-context';
import { supplierResumeStep } from '@/lib/signup-journey';
import { useFarm } from '@/lib/farm-context';
import { PartnerPendingGuide } from '@/components/app/partner-pending-guide';
import { useSupplier } from '@/lib/use-supplier';
import {
  KYC_DOCUMENT_TYPES, fetchKycDocuments, fetchPayoutAccounts, kycDocumentUrl,
  formatDate, supplierStatusTone,
  type KycDocument, type KycDocumentType, type PayoutAccount, type PayoutMethod,
} from '@/lib/marketplace';
import { cn } from '@/lib/utils';
import { KENYA_COUNTIES, townsForCounty } from '@/lib/kenya-locations';
import { LocationPicker } from '@/components/marketplace/location-picker';

type DetailsForm = {
  supplier_type: 'INDIVIDUAL' | 'BUSINESS';
  legal_name: string;
  trading_name: string;
  contact_person: string;
  contact_phone: string;
  contact_email: string;
  physical_address: string;
  location_lat: number | null;
  location_lng: number | null;
  country: string;
  county: string;
  town: string;
  registration_number: string;
  tax_pin: string;
};

type PayoutForm = {
  method: PayoutMethod;
  account_holder_name: string;
  account_number: string;
  bank_name: string;
  bank_branch: string;
  mobile_provider: string;
  mobile_number: string;
};

const EMPTY_DETAILS: DetailsForm = {
  supplier_type: 'BUSINESS',
  legal_name: '',
  trading_name: '',
  contact_person: '',
  contact_phone: '',
  contact_email: '',
  physical_address: '',
  location_lat: null,
  location_lng: null,
  country: 'Kenya',
  county: '',
  town: '',
  registration_number: '',
  tax_pin: '',
};

const EMPTY_PAYOUT: PayoutForm = {
  method: 'MOBILE_MONEY',
  account_holder_name: '',
  account_number: '',
  bank_name: '',
  bank_branch: '',
  mobile_provider: '',
  mobile_number: '',
};

const KENYAN_MOBILE_MONEY_PROVIDERS = ['M-PESA (Safaricom)', 'Airtel Money', 'T-Kash (Telkom)'] as const;

const KENYAN_BANKS = [
  'Absa Bank Kenya', 'Access Bank Kenya', 'African Banking Corporation (ABC Bank)',
  'Bank of Africa Kenya', 'Citibank N.A. Kenya', 'Consolidated Bank of Kenya',
  'Co-operative Bank of Kenya', 'Credit Bank', 'Development Bank of Kenya',
  'Diamond Trust Bank Kenya', 'DIB Bank Kenya', 'Ecobank Kenya', 'Equity Bank Kenya',
  'Family Bank', 'First Community Bank', 'Guaranty Trust Bank Kenya',
  'Guardian Bank', 'Gulf African Bank', 'Habib Bank AG Zurich', 'I&M Bank',
  'Kingdom Bank', 'Mayfair CIB Bank', 'M-Oriental Bank', 'National Bank of Kenya',
  'NCBA Bank Kenya', 'Paramount Bank', 'Prime Bank', 'Sidian Bank',
  'Spire Bank', 'Standard Chartered Bank Kenya', 'Stanbic Bank Kenya',
  'UBA Kenya Bank', 'Victoria Commercial Bank',
] as const;

const MAX_DOC_BYTES = 10 * 1024 * 1024;

export default function SupplierOnboardingPage() {
  const { t } = usePreferences();
  const { user } = useAuth();
  const { supplier, loading: supplierLoading, reload, setSupplier } = useSupplier();
  const { refreshFarms } = useFarm();

  const [step, setStep] = useState(0);
  const resumeKey = useRef<string|null>(null);
  const [details, setDetails] = useState<DetailsForm>(EMPTY_DETAILS);
  const [payout, setPayout] = useState<PayoutForm>(EMPTY_PAYOUT);
  const [documents, setDocuments] = useState<KycDocument[]>([]);
  const [accounts, setAccounts] = useState<PayoutAccount[]>([]);
  const [docType, setDocType] = useState<KycDocumentType>('NATIONAL_ID');
  const [uploading, setUploading] = useState(false);
  const [savingDetails, setSavingDetails] = useState(false);
  const [savingPayout, setSavingPayout] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);

  useEffect(() => {
    if (!supplier) return;
    setDetails({
      supplier_type: supplier.supplier_type === 'INDIVIDUAL' ? 'INDIVIDUAL' : 'BUSINESS',
      legal_name: supplier.legal_name ?? '',
      trading_name: supplier.trading_name ?? '',
      contact_person: supplier.contact_person ?? '',
      contact_phone: supplier.contact_phone ?? '',
      contact_email: supplier.contact_email ?? '',
      physical_address: supplier.physical_address ?? '',
      location_lat: supplier.location_lat ?? null,
      location_lng: supplier.location_lng ?? null,
      country: supplier.country ?? 'Kenya',
      county: supplier.county ?? '',
      town: supplier.town ?? '',
      registration_number: supplier.registration_number ?? '',
      tax_pin: supplier.tax_pin ?? '',
    });
    setAcceptedTerms(Boolean(supplier.terms_accepted_at));
  }, [supplier]);

  useEffect(() => {
    if (!supplier) return;
    let alive=true;
    const key=supplier.id+':'+supplier.status;
    Promise.all([fetchKycDocuments(supplier.id), fetchPayoutAccounts(supplier.id)])
      .then(([docs, accts]) => {
        if(!alive)return;
        setDocuments(docs);setAccounts(accts);
        if(resumeKey.current!==key){
          resumeKey.current=key;
          const detailsSaved=Boolean(supplier.legal_name?.trim()&&supplier.contact_person?.trim()&&supplier.contact_phone?.trim()&&supplier.country?.trim()&&supplier.location_lat!=null&&supplier.location_lng!=null
            &&(supplier.country.trim().toLowerCase()!=='kenya'||(supplier.county&&supplier.town))
            &&(supplier.supplier_type!=='BUSINESS'||(supplier.registration_number&&supplier.tax_pin)));
          setStep(supplierResumeStep(supplier.status,detailsSaved,docs.some(d=>d.status!=='REJECTED'),accts.some(a=>a.status!=='REJECTED')));
        }
      })
      .catch(() => {
        if(!alive)return;setDocuments([]);setAccounts([]);
        setError('Could not load saved verification details. Refresh to continue safely.');
      });
    return()=>{alive=false};
  }, [supplier]);

  useEffect(()=>{if(supplier?.status==='PENDING_VERIFICATION')setStep(3)},[supplier?.status]);

  const defaultAccount = useMemo(
    () => accounts.find((a) => a.is_default) ?? accounts[0] ?? null,
    [accounts]
  );

  const isBusiness = details.supplier_type === 'BUSINESS';



  const saveDetails = async () => {
    setError('');
    if (details.location_lat == null || details.location_lng == null) {
      setError('Please search for and select your exact pickup location, or use current location.');
      return false;
    }
    if (!details.legal_name.trim() || !details.country.trim()) {
      setError(t('mp.onb.required'));
      return false;
    }
    if (details.country.trim().toLowerCase() === 'kenya' && (!details.county || !details.town)) {
      setError('Please select a county and town for your business.');
      return false;
    }
    if (isBusiness && (!details.registration_number.trim() || !details.tax_pin.trim())) {
      setError(t('mp.onb.requiredForBusiness'));
      return false;
    }
    setSavingDetails(true);
    const payload = {
      supplier_type: details.supplier_type,
      legal_name: details.legal_name.trim(),
      trading_name: details.trading_name.trim() || null,
      contact_person: details.contact_person.trim() || null,
      contact_phone: details.contact_phone.trim() || null,
      contact_email: details.contact_email.trim() || null,
      physical_address: details.physical_address.trim() || null,
      location_lat: details.location_lat,
      location_lng: details.location_lng,
      country: details.country.trim(),
      county: details.county.trim() || null,
      town: details.town.trim() || null,
      registration_number: details.registration_number.trim() || null,
      tax_pin: details.tax_pin.trim() || null,
      updated_at: new Date().toISOString(),
    };

    let error;
    if (supplier) {
      ({ error } = await supabase.from('suppliers').update(payload).eq('id', supplier.id));
    } else {
      if (!user?.id) {
        setSavingDetails(false);
        setError(t('mp.saveFailed'));
        return false;
      }
      ({ error } = await supabase.from('suppliers').insert({ ...payload, user_id: user.id }));
    }

    setSavingDetails(false);
    if (error) {
      setError(t('mp.saveFailed'));
      return false;
    }
    await reload();
    await refreshFarms();
    toast.success(t('mp.onb.detailsSaved'));
    return true;
  };

  const uploadDocument = async (file: File) => {
    if (!supplier) {
      const ok = await saveDetails();
      if (!ok) return;
    }
    if (file.size > MAX_DOC_BYTES) {
      toast.error(t('mp.onb.uploadFailed'));
      return;
    }

    setUploading(true);
    const { data: current } = await supabase
      .from('suppliers')
      .select('id')
      .maybeSingle();

    if (!current) {
      setUploading(false);
      toast.error(t('mp.onb.uploadFailed'));
      return;
    }

    const supplierId = current.id as string;
    const ext = file.name.split('.').pop()?.toLowerCase() ?? 'pdf';
    const path = `${supplierId}/${crypto.randomUUID()}.${ext}`;
    const { error: uploadError } = await supabase.storage
      .from('supplier-kyc')
      .upload(path, file, { upsert: false, contentType: file.type });

    if (uploadError) {
      setUploading(false);
      toast.error(t('mp.onb.uploadFailed'));
      return;
    }

    const { error: insertError } = await supabase.from('supplier_kyc_documents').insert({
      supplier_id: supplierId,
      document_type: docType,
      storage_path: path,
      file_name: file.name,
      mime_type: file.type,
      file_size_bytes: file.size,
    });

    if (insertError) {
      await supabase.storage.from('supplier-kyc').remove([path]);
      setUploading(false);
      toast.error(t('mp.onb.uploadFailed'));
      return;
    }

    setDocuments(await fetchKycDocuments(supplierId));
    setUploading(false);
    toast.success(t('mp.onb.uploaded'));
  };

  const removeDocument = async (doc: KycDocument) => {
    const { error } = await supabase.from('supplier_kyc_documents').delete().eq('id', doc.id);
    if (error) {
      toast.error(t('mp.saveFailed'));
      return;
    }
    await supabase.storage.from('supplier-kyc').remove([doc.storage_path]);
    if (supplier) setDocuments(await fetchKycDocuments(supplier.id));
    toast.success(t('mp.onb.documentRemoved'));
  };

  const savePayout = async () => {
    if (!supplier) {
      const ok = await saveDetails();
      if (!ok) return false;
    }
    const { data: current } = await supabase.from('suppliers').select('id').maybeSingle();
    if (!current) {
      setError(t('mp.saveFailed'));
      return false;
    }
    const supplierId = current.id as string;
    setError('');
    const isBank = payout.method === 'BANK';
    if (!payout.account_holder_name.trim()) {
      setError(t('mp.onb.required'));
      return false;
    }
    if (isBank) {
      if (!payout.bank_name.trim() || !/^\d{6,20}$/.test(payout.account_number.trim())) {
        setError(t('mp.onb.accountNumberHint'));
        return false;
      }
    } else if (!payout.mobile_provider.trim() || !/^\+?\d{9,15}$/.test(payout.mobile_number.trim())) {
      setError(t('mp.onb.required'));
      return false;
    }

    setSavingPayout(true);
    const { error } = await supabase.rpc('upsert_supplier_payout_account', {
      p_supplier_id: supplierId,
      p_method: payout.method,
      p_account_holder_name: payout.account_holder_name.trim(),
      p_account_number: isBank ? payout.account_number.trim() : null,
      p_bank_name: isBank ? payout.bank_name.trim() : null,
      p_bank_branch: isBank ? payout.bank_branch.trim() || null : null,
      p_mobile_provider: isBank ? null : payout.mobile_provider.trim(),
      p_mobile_number: isBank ? null : payout.mobile_number.trim(),
      p_is_default: true,
    });
    setSavingPayout(false);

    if (error) {
      setError(t('mp.saveFailed'));
      return false;
    }

    setAccounts(await fetchPayoutAccounts(supplierId));
    setPayout(EMPTY_PAYOUT);
    toast.success(t('mp.onb.payoutSaved'));
    return true;
  };

  const submit = async () => {
    if (!supplier) return;
    if (supplier.location_lat == null || supplier.location_lng == null) {
      setError('A supplier pickup location is required. Return to Business Details and select your exact pickup point before submitting.');
      setStep(0);
      return;
    }
    setError('');
    setSubmitting(true);
    const { error: rpcError } = await supabase.rpc('submit_supplier_application', {
      p_supplier_id: supplier.id,
    });
    if (rpcError) {
      setSubmitting(false);
      setError(t('mp.onb.submitFailed'));
      return;
    }
    const fresh = await supabase
      .from('suppliers')
      .select('*')
      .eq('id', supplier.id)
      .maybeSingle();
    if (fresh.data) setSupplier(fresh.data as typeof supplier);
    await refreshFarms();
    setSubmitting(false);
    toast.success(t('mp.onb.submitted'));
  };

  if (supplierLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const steps = [
    { key: 'stepBusiness', icon: Building2 },
    { key: 'stepDocuments', icon: FileText },
    { key: 'stepPayout', icon: CreditCard },
    { key: 'stepReview', icon: ClipboardCheck },
  ];

  const isSubmitted = supplier && supplier.status !== 'DRAFT';
  const canSubmit = !supplier || ['DRAFT','REJECTED','EXPIRED'].includes(supplier.status);
  const missing: string[] = [];
  if (!supplier?.legal_name) missing.push(t('mp.onb.stepBusiness'));
  if (supplier?.location_lat == null || supplier?.location_lng == null) missing.push('Supplier pickup location');
  if (documents.length === 0) missing.push(t('mp.onb.stepDocuments'));
  if (!defaultAccount) missing.push(t('mp.onb.stepPayout'));

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold">{t('mp.onb.title')}</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">{t('mp.onb.subtitle')}</p>
      </div>

      {supplier?.status==='PENDING_VERIFICATION'&&<PartnerPendingGuide role="supplier" id={supplier.id} status={supplier.status}/>}
      {isSubmitted && (
        <Card className="border-border">
          <CardContent className="flex flex-wrap items-center gap-3 p-4">
            <Badge variant="outline" className={cn('text-xs', supplierStatusTone(supplier.status))}>
              {t(`mp.supStatus.${supplier.status}`)}
            </Badge>
            <p className="flex-1 text-sm text-muted-foreground">
              {supplier.status_reason || t('mp.onb.submittedBody')}
            </p>
            {supplier.status==='APPROVED'?<Button asChild size="sm" variant="outline"><Link href="/app/supplier">{t('nav.supplierPortal')}</Link></Button>:<Button size="sm" variant="outline" onClick={()=>void reload().then(()=>refreshFarms())}>Check verification status</Button>}
          </CardContent>
        </Card>
      )}

      <div className="flex items-center gap-2">
        {steps.map((s, index) => {
          const Icon = s.icon;
          const done = index < step;
          const active = index === step;
          return (
            <div key={s.key} className="flex flex-1 items-center gap-2">
              <button
                type="button"
                onClick={() => setStep(index)}
                className={cn(
                  'flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-colors',
                  active
                    ? 'border-primary bg-primary text-primary-foreground'
                    : done
                      ? 'border-success/30 bg-success/10 text-success'
                      : 'border-border bg-muted text-muted-foreground'
                )}
                aria-label={t(`mp.onb.${s.key}`)}
              >
                {done ? <Check className="h-4 w-4" /> : <Icon className="h-4 w-4" />}
              </button>
              <span
                className={cn(
                  'hidden truncate text-xs sm:block',
                  active ? 'font-medium text-foreground' : 'text-muted-foreground'
                )}
              >
                {t(`mp.onb.${s.key}`)}
              </span>
              {index < steps.length - 1 && (
                <div className={cn('h-px flex-1', done ? 'bg-success/30' : 'bg-border')} />
              )}
            </div>
          );
        })}
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
          <p className="text-sm text-destructive">{error}</p>
        </div>
      )}

      {step === 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('mp.onb.businessTitle')}</CardTitle>
            <p className="text-sm text-muted-foreground">{t('mp.onb.businessBody')}</p>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              {(['BUSINESS', 'INDIVIDUAL'] as const).map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => setDetails({ ...details, supplier_type: type })}
                  className={cn(
                    'flex items-start gap-3 rounded-lg border p-3 text-left transition-colors',
                    details.supplier_type === type
                      ? 'border-primary bg-primary/5'
                      : 'border-border hover:bg-muted/50'
                  )}
                >
                  {type === 'BUSINESS'
                    ? <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    : <User className="mt-0.5 h-4 w-4 shrink-0 text-primary" />}
                  <div>
                    <p className="text-sm font-medium">
                      {t(type === 'BUSINESS' ? 'mp.onb.business' : 'mp.onb.individual')}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {t(type === 'BUSINESS' ? 'mp.onb.businessHint' : 'mp.onb.individualHint')}
                    </p>
                  </div>
                </button>
              ))}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="d-legal">{t('mp.onb.legalName')}</Label>
                <Input
                  id="d-legal"
                  value={details.legal_name}
                  onChange={(e) => setDetails({ ...details, legal_name: e.target.value })}
                />
                <p className="text-xs text-muted-foreground">{t('mp.onb.legalNameHint')}</p>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="d-trading">{t('mp.onb.tradingName')}</Label>
                <Input
                  id="d-trading"
                  value={details.trading_name}
                  onChange={(e) => setDetails({ ...details, trading_name: e.target.value })}
                />
                <p className="text-xs text-muted-foreground">{t('mp.onb.tradingNameHint')}</p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="d-person">{t('mp.onb.contactPerson')}</Label>
                <Input
                  id="d-person"
                  value={details.contact_person}
                  onChange={(e) => setDetails({ ...details, contact_person: e.target.value })}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="d-phone">{t('mp.onb.contactPhone')}</Label>
                <Input
                  id="d-phone"
                  inputMode="tel"
                  value={details.contact_phone}
                  onChange={(e) => setDetails({ ...details, contact_phone: e.target.value })}
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="d-email">{t('mp.onb.contactEmail')}</Label>
                <Input
                  id="d-email"
                  type="email"
                  value={details.contact_email}
                  onChange={(e) => setDetails({ ...details, contact_email: e.target.value })}
                />
              </div>

              <div className="sm:col-span-2 rounded-lg border border-border p-3">
                <LocationPicker
                  label="Supplier pickup location"
                  value={details.physical_address}
                  coordinates={details.location_lat != null && details.location_lng != null ? { lat: details.location_lat, lng: details.location_lng } : null}
                  onTextChange={(value) => setDetails((current) => ({ ...current, physical_address: value, location_lat: null, location_lng: null }))}
                  onSelect={(place) => setDetails((current) => ({ ...current, physical_address: place.address, location_lat: place.lat, location_lng: place.lng }))}
                  onCapture={(location) => { setDetails((current) => ({ ...current, location_lat: location.lat, location_lng: location.lng })); toast.success('Supplier pickup location captured.'); }}
                  helperText="Choose the exact point where drivers collect orders. Search by business name, address, town, village or landmark, or use current location."
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="d-country">{t('mp.onb.country')}</Label>
                <Input
                  id="d-country"
                  value={details.country}
                  onChange={(e) => setDetails({ ...details, country: e.target.value })}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="d-county">{t('mp.onb.county')}</Label>
                <Select
                  value={details.county}
                  onValueChange={(v) => setDetails({ ...details, county: v, town: '' })}
                >
                  <SelectTrigger id="d-county"><SelectValue placeholder="Select county" /></SelectTrigger>
                  <SelectContent>
                    {KENYA_COUNTIES.map((c) => (
                      <SelectItem key={c} value={c}>{c}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="d-town">{t('mp.onb.town')}</Label>
                <Select
                  value={details.town}
                  onValueChange={(v) => setDetails({ ...details, town: v })}
                  disabled={!details.county}
                >
                  <SelectTrigger id="d-town"><SelectValue placeholder={details.county ? 'Select town' : 'Select county first'} /></SelectTrigger>
                  <SelectContent>
                    {townsForCounty(details.county).map((tw) => (
                      <SelectItem key={tw} value={tw}>{tw}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="d-reg">{t('mp.onb.registrationNumber')}</Label>
                <Input
                  id="d-reg"
                  value={details.registration_number}
                  onChange={(e) => setDetails({ ...details, registration_number: e.target.value })}
                />
                {isBusiness && (
                  <p className="text-xs text-muted-foreground">{t('mp.onb.requiredForBusiness')}</p>
                )}
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="d-tax">{t('mp.onb.taxPin')}</Label>
                <Input
                  id="d-tax"
                  value={details.tax_pin}
                  onChange={(e) => setDetails({ ...details, tax_pin: e.target.value })}
                />
                {isBusiness && (
                  <p className="text-xs text-muted-foreground">{t('mp.onb.requiredForBusiness')}</p>
                )}
              </div>
            </div>
          </CardContent>
          <div className="flex justify-end border-t border-border p-4">
            <Button
              onClick={async () => {
                if (await saveDetails()) setStep(1);
              }}
              disabled={savingDetails}
            >
              {savingDetails && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t('mp.onb.saveDetails')}
            </Button>
          </div>
        </Card>
      )}

      {step === 1 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('mp.onb.documentsTitle')}</CardTitle>
            <p className="text-sm text-muted-foreground">{t('mp.onb.documentsBody')}</p>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
              <div className="space-y-1.5">
                <Label>{t('mp.onb.documentType')}</Label>
                <Select value={docType} onValueChange={(v) => setDocType(v as KycDocumentType)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {KYC_DOCUMENT_TYPES.map((type) => (
                      <SelectItem key={type} value={type}>
                        {t(`mp.docType.${type}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <label className={cn('cursor-pointer', uploading && 'pointer-events-none opacity-60')}>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/heic,application/pdf"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) uploadDocument(file);
                  }}
                />
                <span className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90">
                  {uploading ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Upload className="mr-2 h-4 w-4" />
                  )}
                  {uploading ? t('mp.onb.uploading') : t('mp.onb.upload')}
                </span>
              </label>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-medium">{t('mp.onb.yourDocuments')}</p>
              {documents.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">
                  {t('mp.onb.noDocuments')}
                </p>
              ) : (
                documents.map((doc) => (
                  <div
                    key={doc.id}
                    className="flex flex-wrap items-center gap-3 rounded-lg border border-border p-3"
                  >
                    <FileText className="h-5 w-5 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{t(`mp.docType.${doc.document_type}`)}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {doc.file_name} · {formatDate(doc.created_at)}
                      </p>
                    </div>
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
                    <div className="flex items-center gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={async () => {
                          const url = await kycDocumentUrl(doc.storage_path);
                          if (url) window.open(url, '_blank', 'noopener');
                          else toast.error(t('mp.loadFailed'));
                        }}
                      >
                        {t('mp.onb.viewDocument')}
                      </Button>
                      {doc.status !== 'APPROVED' && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-muted-foreground hover:text-destructive"
                          onClick={() => removeDocument(doc)}
                          aria-label={t('mp.onb.removeDocument')}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                    {doc.review_notes && (
                      <p className="w-full text-xs text-muted-foreground">{doc.review_notes}</p>
                    )}
                  </div>
                ))
              )}
            </div>
          </CardContent>
          <div className="flex justify-between border-t border-border p-4">
            <Button variant="ghost" onClick={() => setStep(0)}>
              <ArrowLeft className="mr-1.5 h-4 w-4" />
              {t('mp.onb.back')}
            </Button>
            <Button
              onClick={() => {
                if (documents.length === 0) {
                  setError(t('mp.onb.needOneDocument'));
                  return;
                }
                setError('');
                setStep(2);
              }}
            >
              {t('mp.onb.next')}
              <ArrowRight className="ml-1.5 h-4 w-4" />
            </Button>
          </div>
        </Card>
      )}

      {step === 2 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('mp.onb.payoutTitle')}</CardTitle>
            <p className="text-sm text-muted-foreground">{t('mp.onb.payoutBody')}</p>
          </CardHeader>
          <CardContent className="space-y-4">
            {defaultAccount && (
              <div className="rounded-lg border border-border bg-muted/40 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    {t('mp.onb.currentPayout')}
                  </p>
                  <Badge
                    variant="outline"
                    className={cn(
                      'text-xs',
                      defaultAccount.status === 'VERIFIED'
                        ? 'border-success/20 text-success'
                        : defaultAccount.status === 'REJECTED'
                          ? 'border-destructive/20 text-destructive'
                          : 'border-warning/20 text-warning'
                    )}
                  >
                    {t(`mp.onb.payoutStatus.${defaultAccount.status}`)}
                  </Badge>
                </div>
                <p className="mt-2 text-sm font-medium">{defaultAccount.account_holder_name}</p>
                <p className="text-xs text-muted-foreground">
                  {defaultAccount.method === 'BANK'
                    ? `${defaultAccount.bank_name ?? ''} · ${defaultAccount.account_number_masked ?? ''}`
                    : `${defaultAccount.mobile_provider ?? ''} · ${defaultAccount.mobile_number_masked ?? ''}`}
                </p>
                <p className="mt-1.5 text-xs text-muted-foreground">{t('mp.onb.payoutSavedHint')}</p>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              {(['MOBILE_MONEY', 'BANK'] as const).map((method) => (
                <button
                  key={method}
                  type="button"
                  onClick={() => setPayout({ ...payout, method })}
                  className={cn(
                    'rounded-lg border p-3 text-left transition-colors',
                    payout.method === method
                      ? 'border-primary bg-primary/5'
                      : 'border-border hover:bg-muted/50'
                  )}
                >
                  <p className="text-sm font-medium">
                    {t(method === 'BANK' ? 'mp.onb.bank' : 'mp.onb.mobileMoney')}
                  </p>
                </button>
              ))}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="po-holder">{t('mp.onb.accountHolder')}</Label>
                <Input
                  id="po-holder"
                  value={payout.account_holder_name}
                  onChange={(e) => setPayout({ ...payout, account_holder_name: e.target.value })}
                />
              </div>

              {payout.method === 'BANK' ? (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="po-bank">{t('mp.onb.bankName')}</Label>
                    <Select
                      value={payout.bank_name}
                      onValueChange={(value) => setPayout({ ...payout, bank_name: value })}
                    >
                      <SelectTrigger id="po-bank"><SelectValue placeholder="Select Kenyan bank" /></SelectTrigger>
                      <SelectContent>
                        {KENYAN_BANKS.map((bank) => (
                          <SelectItem key={bank} value={bank}>{bank}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="po-branch">{t('mp.onb.bankBranch')}</Label>
                    <Input
                      id="po-branch"
                      value={payout.bank_branch}
                      onChange={(e) => setPayout({ ...payout, bank_branch: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="po-account">{t('mp.onb.accountNumber')}</Label>
                    <Input
                      id="po-account"
                      inputMode="numeric"
                      autoComplete="off"
                      value={payout.account_number}
                      onChange={(e) => setPayout({ ...payout, account_number: e.target.value })}
                    />
                    <p className="text-xs text-muted-foreground">{t('mp.onb.accountNumberHint')}</p>
                  </div>
                </>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="po-provider">{t('mp.onb.mobileProvider')}</Label>
                    <Select
                      value={payout.mobile_provider}
                      onValueChange={(value) => setPayout({ ...payout, mobile_provider: value })}
                    >
                      <SelectTrigger id="po-provider"><SelectValue placeholder="Select mobile money provider" /></SelectTrigger>
                      <SelectContent>
                        {KENYAN_MOBILE_MONEY_PROVIDERS.map((provider) => (
                          <SelectItem key={provider} value={provider}>{provider}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="po-mobile">{t('mp.onb.mobileNumber')}</Label>
                    <Input
                      id="po-mobile"
                      inputMode="tel"
                      value={payout.mobile_number}
                      onChange={(e) => setPayout({ ...payout, mobile_number: e.target.value })}
                    />
                  </div>
                </>
              )}
            </div>

            <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              <p className="text-xs text-muted-foreground">{t('mp.onb.payoutSavedHint')}</p>
            </div>
          </CardContent>
          <div className="flex justify-between border-t border-border p-4">
            <Button variant="ghost" onClick={() => setStep(1)}>
              <ArrowLeft className="mr-1.5 h-4 w-4" />
              {t('mp.onb.back')}
            </Button>
            <div className="flex gap-2">
              <Button
                variant="outline"
                onClick={savePayout}
                disabled={savingPayout}
              >
                {savingPayout && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t('mp.onb.savePayout')}
              </Button>
              <Button
                onClick={() => {
                  if (!defaultAccount && accounts.length === 0) {
                    setError(t('mp.onb.needPayout'));
                    return;
                  }
                  setError('');
                  setStep(3);
                }}
              >
                {t('mp.onb.next')}
                <ArrowRight className="ml-1.5 h-4 w-4" />
              </Button>
            </div>
          </div>
        </Card>
      )}

      {step === 3 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('mp.onb.reviewTitle')}</CardTitle>
            <p className="text-sm text-muted-foreground">{t('mp.onb.reviewBody')}</p>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="rounded-lg border border-border p-3">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {t('mp.onb.reviewBusiness')}
              </p>
              <p className="mt-1.5 text-sm font-medium">
                {supplier?.trading_name || supplier?.legal_name || details.legal_name}
              </p>
              <p className="text-xs text-muted-foreground">
                {t(details.supplier_type === 'BUSINESS' ? 'mp.onb.business' : 'mp.onb.individual')}
                {supplier?.county ? ` · ${supplier.county}` : ''}
                {supplier?.town ? ` · ${supplier.town}` : ''}
              </p>
              <p className="mt-2 text-xs font-medium">Supplier pickup location</p>
              <p className="text-xs text-muted-foreground">{supplier?.physical_address || 'Pickup location not yet selected'}</p>
              {supplier?.location_lat != null && supplier?.location_lng != null && (
                <p className="font-mono text-[11px] text-muted-foreground">{supplier.location_lat.toFixed(5)}, {supplier.location_lng.toFixed(5)}</p>
              )}
              {supplier?.registration_number && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {t('mp.onb.registrationNumber')}: {supplier.registration_number}
                </p>
              )}
            </div>

            <div className="rounded-lg border border-border p-3">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {t('mp.onb.reviewDocuments')}
              </p>
              <p className="mt-1.5 text-sm">
                {documents.length > 0
                  ? documents.map((d) => t(`mp.docType.${d.document_type}`)).join(', ')
                  : t('mp.onb.noDocuments')}
              </p>
            </div>

            <div className="rounded-lg border border-border p-3">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {t('mp.onb.reviewPayout')}
              </p>
              {defaultAccount ? (
                <>
                  <p className="mt-1.5 text-sm font-medium">{defaultAccount.account_holder_name}</p>
                  <p className="text-xs text-muted-foreground">
                    {defaultAccount.method === 'BANK'
                      ? `${defaultAccount.bank_name ?? ''} · ${defaultAccount.account_number_masked ?? ''}`
                      : `${defaultAccount.mobile_provider ?? ''} · ${defaultAccount.mobile_number_masked ?? ''}`}
                  </p>
                </>
              ) : (
                <p className="mt-1.5 text-sm text-muted-foreground">{t('mp.onb.needPayout')}</p>
              )}
            </div>

            <label className="flex items-start gap-2.5 rounded-lg border border-border p-3">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]"
                checked={acceptedTerms}
                onChange={async (e) => {
                  const checked = e.target.checked;
                  setAcceptedTerms(checked);
                  if (supplier) {
                    await supabase
                      .from('suppliers')
                      .update({ terms_accepted_at: checked ? new Date().toISOString() : null })
                      .eq('id', supplier.id);
                    await reload();
                  }
                }}
              />
              <span className="text-xs text-muted-foreground">{t('mp.onb.terms')}</span>
            </label>

            {missing.length > 0 && (
              <div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/5 px-3 py-2.5">
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                <p className="text-xs text-warning">
                  {t('mp.onb.missing', { fields: missing.join(', ') })}
                </p>
              </div>
            )}

            {canSubmit && (
              <div className="flex justify-between border-t border-border pt-4">
                <Button variant="ghost" onClick={() => setStep(2)}>
                  <ArrowLeft className="mr-1.5 h-4 w-4" />
                  {t('mp.onb.back')}
                </Button>
                <Button
                  onClick={submit}
                  disabled={submitting || missing.length > 0 || !acceptedTerms}
                >
                  {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {submitting ? t('mp.onb.submitting') : t('mp.onb.submit')}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
