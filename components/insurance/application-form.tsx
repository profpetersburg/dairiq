'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Loader2, Plus, ChevronRight, ArrowLeft, Trash2,
  Shield, AlertCircle, CheckCircle2, Save, User,
  MapPin, Stethoscope, HeartPulse, Umbrella, ClipboardCheck,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth-context';
import { usePreferences } from '@/lib/preferences-context';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import {
  fetchProducts, createApplication, submitApplication, updateApplicationDraft,
  replaceApplicationAnimals, fetchApplicationAnimals,
  type InsuranceProduct, type InsuranceApplication, type Animal, type AnimalEntry,
} from '@/lib/insurance';

const STEPS = [
  { key: 'proposer', icon: User },
  { key: 'farm', icon: MapPin },
  { key: 'animals', icon: Umbrella },
  { key: 'veterinary', icon: Stethoscope },
  { key: 'risk', icon: HeartPulse },
  { key: 'cover', icon: Shield },
  { key: 'declaration', icon: ClipboardCheck },
] as const;

type YesNo = 'yes' | 'no' | '';

type FormData = {
  // Proposer
  proposerName: string;
  proposerKraPin: string;
  proposerPostalAddress: string;
  proposerEmail: string;
  proposerPhone: string;
  proposerGroupName: string;
  // Farm
  farmLocation: string;
  farmYearsOperating: string;
  farmHandlingFacilities: string;
  farmManagerName: string;
  farmManagerPhone: string;
  // Veterinary
  vetName: string;
  vetAddress: string;
  vetPhone: string;
  vetLastVisit: string;
  vetDistanceKm: string;
  // Risk history
  riskAnimalsHealthy: YesNo;
  riskHealthDetails: string;
  riskDiseaseOnFarm: YesNo;
  riskDiseaseDetails: string;
  riskTreatmentRecordsKept: YesNo;
  riskLossesLast24Months: string;
  riskPreviousClaims: string;
  riskVaccinations: string;
  riskPurchaseDistanceKm: string;
  riskOtherUninsuredAnimals: string;
  riskReasonUninsured: string;
  riskAdditionalDisclosures: string;
  // Cover
  coverStart: string;
  coverEnd: string;
  coverExtensionTheft: boolean;
  coverExtensionTransit: boolean;
  coverExtensionCalving: boolean;
  // Declaration
  declConfirmed: boolean;
  declConsent: boolean;
  declAcceptedBy: string;
  declCapacity: string;
};

const initialForm: FormData = {
  proposerName: '', proposerKraPin: '', proposerPostalAddress: '', proposerEmail: '',
  proposerPhone: '', proposerGroupName: '',
  farmLocation: '', farmYearsOperating: '', farmHandlingFacilities: '',
  farmManagerName: '', farmManagerPhone: '',
  vetName: '', vetAddress: '', vetPhone: '', vetLastVisit: '', vetDistanceKm: '',
  riskAnimalsHealthy: '', riskHealthDetails: '', riskDiseaseOnFarm: '', riskDiseaseDetails: '',
  riskTreatmentRecordsKept: '', riskLossesLast24Months: '', riskPreviousClaims: '',
  riskVaccinations: '', riskPurchaseDistanceKm: '', riskOtherUninsuredAnimals: '',
  riskReasonUninsured: '', riskAdditionalDisclosures: '',
  coverStart: '', coverEnd: '',
  coverExtensionTheft: false, coverExtensionTransit: false, coverExtensionCalving: false,
  declConfirmed: false, declConsent: false, declAcceptedBy: '', declCapacity: '',
};

export function ApplicationForm({
  farmId, farmName, farmLocation, existingApplication, onBack, onSubmitted, partnerDisclosureAcknowledgement,
}: {
  partnerDisclosureAcknowledgement: { version: string; acceptedAt: string; userId: string | null } | null;
  farmId: string;
  farmName: string;
  farmLocation: string;
  existingApplication?: InsuranceApplication | null;
  onBack: () => void;
  onSubmitted: (id: string) => void;
}) {
  const { t } = usePreferences();
  const { user } = useAuth();
  const [products, setProducts] = useState<InsuranceProduct[]>([]);
  const [animals, setAnimals] = useState<Animal[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedProductId, setSelectedProductId] = useState('');
  const [step, setStep] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [form, setForm] = useState<FormData>({
    ...initialForm,
    proposerName: '',
    proposerEmail: user?.email || '',
    farmLocation: farmLocation || '',
  });
  const [animalEntries, setAnimalEntries] = useState<AnimalEntry[]>([]);

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const [prods, animalsRes] = await Promise.all([
          fetchProducts(),
          supabase.from('animals').select('id, tag, name, breed, sex, status, birth_date, weight, pregnant, rfid, group_name').eq('farm_id', farmId).order('tag'),
        ]);
        setProducts(prods);
        setAnimals(animalsRes.data as Animal[] || []);

        // If editing existing draft, load its data
        if (existingApplication) {
          setDraftId(existingApplication.id);
          setSelectedProductId(existingApplication.product_id || '');
          const app = existingApplication;
          const p = (app.proposer || {}) as Record<string, unknown>;
          const f = (app.farm_details || {}) as Record<string, unknown>;
          const v = (app.veterinary || {}) as Record<string, unknown>;
          const r = (app.risk_history || {}) as Record<string, unknown>;
          const c = (app.cover || {}) as Record<string, unknown>;
          const d = (app.declarations || {}) as Record<string, unknown>;
          setForm({
            proposerName: (p.name as string) || '',
            proposerKraPin: (p.kra_pin as string) || '',
            proposerPostalAddress: (p.postal_address as string) || '',
            proposerEmail: (p.email as string) || '',
            proposerPhone: (p.phone as string) || '',
            proposerGroupName: (p.group_name as string) || '',
            farmLocation: (f.location as string) || farmLocation || '',
            farmYearsOperating: (f.years_operating as string) || '',
            farmHandlingFacilities: (f.handling_facilities as string) || '',
            farmManagerName: (f.manager_name as string) || '',
            farmManagerPhone: (f.manager_phone as string) || '',
            vetName: (v.name as string) || '',
            vetAddress: (v.address as string) || '',
            vetPhone: (v.phone as string) || '',
            vetLastVisit: (v.last_visit as string) || '',
            vetDistanceKm: (v.distance_km as string) || '',
            riskAnimalsHealthy: (r.animals_healthy as YesNo) || '',
            riskHealthDetails: (r.health_details as string) || '',
            riskDiseaseOnFarm: (r.disease_on_farm as YesNo) || '',
            riskDiseaseDetails: (r.disease_details as string) || '',
            riskTreatmentRecordsKept: (r.treatment_records_kept as YesNo) || '',
            riskLossesLast24Months: (r.losses_last_24_months as string) || '',
            riskPreviousClaims: (r.previous_claims as string) || '',
            riskVaccinations: (r.vaccinations as string) || '',
            riskPurchaseDistanceKm: (r.purchase_distance_km as string) || '',
            riskOtherUninsuredAnimals: (r.other_uninsured_animals as string) || '',
            riskReasonUninsured: (r.reason_uninsured as string) || '',
            riskAdditionalDisclosures: (r.additional_disclosures as string) || '',
            coverStart: (c.start as string) || '',
            coverEnd: (c.end as string) || '',
            coverExtensionTheft: (c.extension_theft as boolean) || false,
            coverExtensionTransit: (c.extension_transit as boolean) || false,
            coverExtensionCalving: (c.extension_calving as boolean) || false,
            declConfirmed: (d.confirmed as boolean) || false,
            declConsent: (d.consent as boolean) || false,
            declAcceptedBy: (d.accepted_by as string) || '',
            declCapacity: (d.capacity as string) || '',
          });

          // Load existing animals
          const existingAnimals = await fetchApplicationAnimals(app.id);
          setAnimalEntries(existingAnimals.map((a) => ({
            animal_id: a.animal_id,
            reference: a.reference || a.tag,
            tag: a.tag,
            name: a.name || '',
            breed: a.breed || '',
            sex: a.sex || '',
            birth_date: a.birth_date,
            age_months: a.age_months,
            weight: a.weight,
            declared_value: a.declared_value,
            health_status: a.health_status || '',
          })));
        }
      } catch (err) {
        toast.error(t('insurance.productsFailed'));
        console.error(err);
      }
      setLoading(false);
    })();
  }, [farmId, farmLocation, existingApplication, t, user?.email]);

  const selectedProduct = products.find((p) => p.id === selectedProductId);

  const set = <K extends keyof FormData>(key: K, value: FormData[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  // --- Animal management ---
  const addAnimalFromRecord = (animal: Animal) => {
    const ageMonths = animal.birth_date
      ? Math.floor((Date.now() - new Date(animal.birth_date).getTime()) / (30.44 * 24 * 60 * 60 * 1000))
      : null;
    setAnimalEntries((prev) => [...prev, {
      animal_id: animal.id,
      reference: animal.name || animal.tag,
      tag: animal.rfid || animal.tag,
      name: animal.name || '',
      breed: animal.breed || '',
      sex: animal.sex || '',
      birth_date: animal.birth_date,
      age_months: ageMonths,
      weight: animal.weight,
      declared_value: null,
      health_status: animal.status || '',
    }]);
  };

  const addBlankAnimal = () => {
    setAnimalEntries((prev) => [...prev, {
      animal_id: null, reference: '', tag: '', name: '', breed: '', sex: '',
      birth_date: null, age_months: null, weight: null, declared_value: null,
      health_status: '',
    }]);
  };

  const removeAnimal = (index: number) => {
    setAnimalEntries((prev) => prev.filter((_, i) => i !== index));
  };

  const updateAnimal = (index: number, field: keyof AnimalEntry, value: string | number | null) => {
    setAnimalEntries((prev) => prev.map((a, i) => i === index ? { ...a, [field]: value } : a));
  };

  const totalSumInsured = useMemo(() => {
    return animalEntries.reduce((sum, a) => sum + (a.declared_value || 0), 0);
  }, [animalEntries]);

  // --- Validation per step ---
  const stepValid = useMemo(() => {
    switch (step) {
      case 0: return !!form.proposerName && !!form.proposerPhone && !!form.proposerEmail && !!form.proposerKraPin;
      case 1: return !!form.farmLocation;
      case 2: return animalEntries.length > 0 && animalEntries.every((a) => !!a.reference && !!a.tag && !!a.breed);
      case 3: return !!form.vetName;
      case 4: return form.riskAnimalsHealthy !== '' && form.riskDiseaseOnFarm !== '' && form.riskTreatmentRecordsKept !== '';
      case 5: return !!form.coverStart && !!form.coverEnd;
      case 6: return form.declConfirmed && form.declConsent && !!form.declAcceptedBy && !!form.declCapacity;
      default: return false;
    }
  }, [step, form, animalEntries]);

  // --- Build DB objects ---
  const buildProposer = (): Record<string, unknown> => ({
    name: form.proposerName,
    kra_pin: form.proposerKraPin,
    postal_address: form.proposerPostalAddress,
    email: form.proposerEmail,
    phone: form.proposerPhone,
    group_name: form.proposerGroupName,
  });

  const buildFarmDetails = (): Record<string, unknown> => ({
    name: farmName,
    location: form.farmLocation,
    years_operating: form.farmYearsOperating,
    handling_facilities: form.farmHandlingFacilities,
    manager_name: form.farmManagerName,
    manager_phone: form.farmManagerPhone,
  });

  const buildVeterinary = (): Record<string, unknown> => ({
    name: form.vetName,
    address: form.vetAddress,
    phone: form.vetPhone,
    last_visit: form.vetLastVisit,
    distance_km: form.vetDistanceKm,
  });

  const buildRiskHistory = (): Record<string, unknown> => ({
    animals_healthy: form.riskAnimalsHealthy,
    health_details: form.riskHealthDetails,
    disease_on_farm: form.riskDiseaseOnFarm,
    disease_details: form.riskDiseaseDetails,
    treatment_records_kept: form.riskTreatmentRecordsKept,
    losses_last_24_months: form.riskLossesLast24Months,
    previous_claims: form.riskPreviousClaims,
    vaccinations: form.riskVaccinations,
    purchase_distance_km: form.riskPurchaseDistanceKm,
    other_uninsured_animals: form.riskOtherUninsuredAnimals,
    reason_uninsured: form.riskReasonUninsured,
    additional_disclosures: form.riskAdditionalDisclosures,
  });

  const buildCover = (): Record<string, unknown> => ({
    start: form.coverStart,
    end: form.coverEnd,
    extension_theft: form.coverExtensionTheft,
    extension_transit: form.coverExtensionTransit,
    extension_calving: form.coverExtensionCalving,
    total_sum_insured: totalSumInsured,
  });

  const buildDeclarations = (): Record<string, unknown> => ({
    confirmed: form.declConfirmed,
    consent: form.declConsent,
    consent_timestamp: form.declConsent ? new Date().toISOString() : null,
    accepted_by: form.declAcceptedBy,
    capacity: form.declCapacity,
    user_id: user?.id || null,
    partner_disclosure_acknowledgement: partnerDisclosureAcknowledgement ? {
      version: partnerDisclosureAcknowledgement.version,
      accepted_at: partnerDisclosureAcknowledgement.acceptedAt,
      user_id: user?.id || partnerDisclosureAcknowledgement.userId,
      parties_acknowledged: ['DairiQ / Ecodrops Group Technologies', 'Modela', 'Geminia Insurance'],
    } : null,
  });

  // --- Save draft ---
  const handleSaveDraft = async () => {
    if (!partnerDisclosureAcknowledgement) { toast.error('Please review and acknowledge the insurance partner roles before continuing.'); return; }
    if (!selectedProduct) { toast.error(t('insurance.selectProduct')); return; }
    setSavingDraft(true);
    try {
      const proposer = buildProposer();
      const farmDetails = buildFarmDetails();
      const veterinary = buildVeterinary();
      const riskHistory = buildRiskHistory();
      const cover = buildCover();
      const declarations = buildDeclarations();

      if (draftId) {
        await updateApplicationDraft(draftId, {
          proposer, farm_details: farmDetails, veterinary, risk_history: riskHistory, cover, declarations,
        });
        await replaceApplicationAnimals(draftId, animalEntries);
        toast.success(t('insurance.draftSaved'));
      } else {
        const id = await createApplication(
          farmId, selectedProduct.id, selectedProduct.modela_product_id,
          proposer, farmDetails, veterinary, riskHistory, cover, declarations, animalEntries,
        );
        setDraftId(id);
        toast.success(t('insurance.draftSaved'));
      }
    } catch (err) {
      toast.error((err as Error).message);
    }
    setSavingDraft(false);
  };

  // --- Submit ---
  const handleSubmit = async () => {
    if (!partnerDisclosureAcknowledgement) { toast.error('Please review and acknowledge the insurance partner roles before continuing.'); return; }
    if (!selectedProduct) { toast.error(t('insurance.selectProduct')); return; }
    if (!stepValid) { toast.error(t('insurance.missingDeclarations')); return; }

    setSubmitting(true);
    try {
      const proposer = buildProposer();
      const farmDetails = buildFarmDetails();
      const veterinary = buildVeterinary();
      const riskHistory = buildRiskHistory();
      const cover = buildCover();
      const declarations = buildDeclarations();

      let appId = draftId;
      if (appId) {
        await updateApplicationDraft(appId, {
          proposer, farm_details: farmDetails, veterinary, risk_history: riskHistory, cover, declarations,
        });
        await replaceApplicationAnimals(appId, animalEntries);
      } else {
        appId = await createApplication(
          farmId, selectedProduct.id, selectedProduct.modela_product_id,
          proposer, farmDetails, veterinary, riskHistory, cover, declarations, animalEntries,
        );
      }

      await submitApplication(appId);
      toast.success(t('insurance.submitSuccess', { ref: '—' }));
      onSubmitted(appId);
    } catch (err) {
      const msg = (err as Error).message;
      toast.error(`${t('insurance.submitFailed')} ${msg}`);
    }
    setSubmitting(false);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const StepIcon = STEPS[step].icon;

  return (
    <div className="space-y-4 max-w-2xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft className="h-4 w-4 mr-1" />
          {t('insurance.back')}
        </Button>
        <Button variant="outline" size="sm" onClick={handleSaveDraft} disabled={savingDraft || !selectedProduct}>
          {savingDraft ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Save className="h-3.5 w-3.5 mr-1.5" />}
          {t('insurance.saveDraft')}
        </Button>
      </div>

      <div>
        <h1 className="font-display text-2xl font-bold">{t('insurance.newApplication')}</h1>
        <p className="text-sm text-muted-foreground mt-0.5">Geminia Livestock Insurance — PartnerDairiQInsurer</p>
      </div>

      <SandboxWarning t={t} products={products} />

      {/* Product selection */}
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

      {/* Step indicator */}
      <div className="flex items-center gap-1">
        {STEPS.map((s, i) => {
          const Icon = s.icon;
          return (
            <div key={s.key} className="flex items-center flex-1">
              <button
                onClick={() => i <= step && setStep(i)}
                disabled={i > step}
                className={cn(
                  'flex items-center justify-center h-8 w-8 rounded-full text-xs font-medium transition-colors shrink-0',
                  i === step ? 'bg-primary text-primary-foreground' :
                  i < step ? 'bg-primary/20 text-primary' : 'bg-muted text-muted-foreground',
                )}
              >
                {i < step ? <CheckCircle2 className="h-4 w-4" /> : <Icon className="h-3.5 w-3.5" />}
              </button>
              {i < STEPS.length - 1 && (
                <div className={cn('h-0.5 flex-1 rounded-full', i < step ? 'bg-primary/30' : 'bg-muted')} />
              )}
            </div>
          );
        })}
      </div>

      {/* Step content */}
      <div className="min-h-[300px]">
        {step === 0 && <ProposerStep form={form} set={set} t={t} />}
        {step === 1 && <FarmStep form={form} set={set} t={t} farmName={farmName} />}
        {step === 2 && (
          <AnimalsStep
            animalEntries={animalEntries}
            animals={animals}
            onAddFromRecord={addAnimalFromRecord}
            onAddBlank={addBlankAnimal}
            onRemove={removeAnimal}
            onUpdate={updateAnimal}
            totalSumInsured={totalSumInsured}
            t={t}
          />
        )}
        {step === 3 && <VeterinaryStep form={form} set={set} t={t} />}
        {step === 4 && <RiskStep form={form} set={set} t={t} />}
        {step === 5 && <CoverStep form={form} set={set} t={t} totalSumInsured={totalSumInsured} />}
        {step === 6 && <DeclarationStep form={form} set={set} t={t} />}
      </div>

      {/* Review screen before submit */}
      {step === 6 && (
        <ReviewScreen form={form} animalEntries={animalEntries} totalSumInsured={totalSumInsured} t={t} />
      )}

      {/* Navigation */}
      <div className="flex justify-between pt-2">
        <Button
          variant="ghost"
          onClick={() => step > 0 ? setStep(step - 1) : onBack()}
        >
          <ArrowLeft className="h-4 w-4 mr-1" />
          {t('insurance.back')}
        </Button>
        {step < STEPS.length - 1 ? (
          <Button
            disabled={!stepValid}
            onClick={() => setStep(step + 1)}
          >
            {t('common.save')}
            <ChevronRight className="h-4 w-4 ml-1" />
          </Button>
        ) : (
          <Button
            disabled={submitting || !stepValid || !selectedProduct}
            onClick={handleSubmit}
          >
            {submitting ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Shield className="h-4 w-4 mr-1.5" />}
            {submitting ? t('insurance.submitting') : t('insurance.submit')}
          </Button>
        )}
      </div>
    </div>
  );
}

// --- Step components ---

type StepProps = {
  form: FormData;
  set: <K extends keyof FormData>(key: K, value: FormData[K]) => void;
  t: (k: string, params?: Record<string, string>) => string;
};

function ProposerStep({ form, set, t }: StepProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <User className="h-4 w-4" />
          {t('insurance.proposerDetails')}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <Field label={t('insurance.proposerName')} required>
          <Input value={form.proposerName} onChange={(e) => set('proposerName', e.target.value)} />
        </Field>
        <Field label={t('insurance.proposerKraPin')} required>
          <Input value={form.proposerKraPin} onChange={(e) => set('proposerKraPin', e.target.value)} placeholder="A123456789X" />
        </Field>
        <Field label={t('insurance.proposerPostalAddress')}>
          <Textarea value={form.proposerPostalAddress} onChange={(e) => set('proposerPostalAddress', e.target.value)} rows={2} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('insurance.proposerEmail')} required>
            <Input type="email" value={form.proposerEmail} onChange={(e) => set('proposerEmail', e.target.value)} />
          </Field>
          <Field label={t('insurance.proposerPhone')} required>
            <Input value={form.proposerPhone} onChange={(e) => set('proposerPhone', e.target.value)} placeholder="0712 345 678" />
          </Field>
        </div>
        <Field label={t('insurance.proposerGroupName')}>
          <Input value={form.proposerGroupName} onChange={(e) => set('proposerGroupName', e.target.value)} />
        </Field>
      </CardContent>
    </Card>
  );
}

function FarmStep({ form, set, t, farmName }: StepProps & { farmName: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <MapPin className="h-4 w-4" />
          {t('insurance.farmDetails')}
        </CardTitle>
        <CardDescription>{farmName}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Field label={t('insurance.farmLocation')} required>
          <Input value={form.farmLocation} onChange={(e) => set('farmLocation', e.target.value)} />
        </Field>
        <Field label={t('insurance.farmYearsOperating')}>
          <Input value={form.farmYearsOperating} onChange={(e) => set('farmYearsOperating', e.target.value)} placeholder="5" />
        </Field>
        <Field label={t('insurance.farmHandlingFacilities')}>
          <Textarea value={form.farmHandlingFacilities} onChange={(e) => set('farmHandlingFacilities', e.target.value)} rows={3} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('insurance.farmManagerName')}>
            <Input value={form.farmManagerName} onChange={(e) => set('farmManagerName', e.target.value)} />
          </Field>
          <Field label={t('insurance.farmManagerPhone')}>
            <Input value={form.farmManagerPhone} onChange={(e) => set('farmManagerPhone', e.target.value)} placeholder="0712 345 678" />
          </Field>
        </div>
      </CardContent>
    </Card>
  );
}

function AnimalsStep({
  animalEntries, animals, onAddFromRecord, onAddBlank, onRemove, onUpdate, totalSumInsured, t,
}: {
  animalEntries: AnimalEntry[];
  animals: Animal[];
  onAddFromRecord: (a: Animal) => void;
  onAddBlank: () => void;
  onRemove: (i: number) => void;
  onUpdate: (i: number, field: keyof AnimalEntry, value: string | number | null) => void;
  totalSumInsured: number;
  t: (k: string, params?: Record<string, string>) => string;
}) {
  const [showPicker, setShowPicker] = useState(false);
  const addedIds = animalEntries.filter((a) => a.animal_id).map((a) => a.animal_id);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <Umbrella className="h-4 w-4" />
          {t('insurance.animalsToInsure')}
        </CardTitle>
        <CardDescription>{t('insurance.animalsHint')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {/* Animal picker from DairiQ records */}
        {animals.length > 0 && (
          <div className="rounded-lg border border-border p-3 space-y-2">
            <button
              onClick={() => setShowPicker(!showPicker)}
              className="flex items-center gap-1.5 text-sm font-medium text-primary"
            >
              <Plus className="h-4 w-4" />
              {t('insurance.addFromHerd')}
            </button>
            {showPicker && (
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {animals.filter((a) => !addedIds.includes(a.id)).map((a) => (
                  <button
                    key={a.id}
                    onClick={() => { onAddFromRecord(a); setShowPicker(false); }}
                    className="w-full flex items-center gap-2 rounded-md border border-border p-2 text-left hover:bg-muted/50 transition-colors"
                  >
                    <Plus className="h-3 w-3 text-primary shrink-0" />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium">{a.tag}</p>
                      <p className="text-xs text-muted-foreground">{a.breed || '—'} · {a.sex === 'F' ? 'Female' : a.sex === 'M' ? 'Male' : '—'}</p>
                    </div>
                  </button>
                ))}
                {animals.filter((a) => !addedIds.includes(a.id)).length === 0 && (
                  <p className="text-xs text-muted-foreground py-2">{t('insurance.allAnimalsAdded')}</p>
                )}
              </div>
            )}
          </div>
        )}

        {/* Manual add */}
        <Button variant="outline" size="sm" onClick={onAddBlank}>
          <Plus className="h-3.5 w-3.5 mr-1.5" />
          {t('insurance.addAnimalManually')}
        </Button>

        {/* Animal entries */}
        {animalEntries.length === 0 ? (
          <p className="text-sm text-muted-foreground py-4 text-center">{t('insurance.noAnimalsAdded')}</p>
        ) : (
          <div className="space-y-3">
            {animalEntries.map((a, i) => (
              <div key={i} className="rounded-lg border border-border p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground">#{i + 1}</span>
                  <button onClick={() => onRemove(i)} className="text-destructive hover:text-destructive/80">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Field label={t('insurance.animalReference')} required small>
                    <Input value={a.reference} onChange={(e) => onUpdate(i, 'reference', e.target.value)} />
                  </Field>
                  <Field label={t('insurance.animalIdentification')} required small>
                    <Input value={a.tag} onChange={(e) => onUpdate(i, 'tag', e.target.value)} placeholder="Tag / RFID number" />
                  </Field>
                  <Field label={t('insurance.animalBreed')} required small>
                    <Input value={a.breed} onChange={(e) => onUpdate(i, 'breed', e.target.value)} />
                  </Field>
                  <Field label={t('insurance.animalAgeMonths')} small>
                    <Input type="number" value={a.age_months ?? ''} onChange={(e) => onUpdate(i, 'age_months', e.target.value ? Number(e.target.value) : null)} />
                  </Field>
                  <Field label={t('insurance.animalValue')} small>
                    <Input type="number" value={a.declared_value ?? ''} onChange={(e) => onUpdate(i, 'declared_value', e.target.value ? Number(e.target.value) : null)} placeholder="KES" />
                  </Field>
                  <Field label={t('insurance.animalSex')} small>
                    <Select value={a.sex} onValueChange={(v) => onUpdate(i, 'sex', v)}>
                      <SelectTrigger><SelectValue placeholder="—" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="F">Female</SelectItem>
                        <SelectItem value="M">Male</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                </div>
              </div>
            ))}
          </div>
        )}

        {animalEntries.length > 0 && (
          <div className="flex justify-between items-center pt-2 border-t">
            <span className="text-sm text-muted-foreground">{t('insurance.totalSumInsured')}</span>
            <span className="font-bold text-lg">KES {totalSumInsured.toLocaleString()}</span>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function VeterinaryStep({ form, set, t }: StepProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <Stethoscope className="h-4 w-4" />
          {t('insurance.veterinaryDetails')}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <Field label={t('insurance.vetName')} required>
          <Input value={form.vetName} onChange={(e) => set('vetName', e.target.value)} />
        </Field>
        <Field label={t('insurance.vetAddress')}>
          <Textarea value={form.vetAddress} onChange={(e) => set('vetAddress', e.target.value)} rows={2} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('insurance.vetPhone')}>
            <Input value={form.vetPhone} onChange={(e) => set('vetPhone', e.target.value)} placeholder="0712 345 678" />
          </Field>
          <Field label={t('insurance.vetLastVisit')}>
            <Input type="date" value={form.vetLastVisit} onChange={(e) => set('vetLastVisit', e.target.value)} />
          </Field>
        </div>
        <Field label={t('insurance.vetDistanceKm')}>
          <Input type="number" value={form.vetDistanceKm} onChange={(e) => set('vetDistanceKm', e.target.value)} placeholder="km" />
        </Field>
      </CardContent>
    </Card>
  );
}

function RiskStep({ form, set, t }: StepProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <HeartPulse className="h-4 w-4" />
          {t('insurance.riskHistory')}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <YesNoField
          label={t('insurance.riskAnimalsHealthy')}
          value={form.riskAnimalsHealthy}
          onChange={(v) => set('riskAnimalsHealthy', v)}
          required
          t={t}
        />
        {form.riskAnimalsHealthy === 'no' && (
          <Field label={t('insurance.riskHealthDetails')}>
            <Textarea value={form.riskHealthDetails} onChange={(e) => set('riskHealthDetails', e.target.value)} rows={2} />
          </Field>
        )}
        <YesNoField
          label={t('insurance.riskDiseaseOnFarm')}
          value={form.riskDiseaseOnFarm}
          onChange={(v) => set('riskDiseaseOnFarm', v)}
          required
          t={t}
        />
        {form.riskDiseaseOnFarm === 'yes' && (
          <Field label={t('insurance.riskDiseaseDetails')}>
            <Textarea value={form.riskDiseaseDetails} onChange={(e) => set('riskDiseaseDetails', e.target.value)} rows={2} />
          </Field>
        )}
        <YesNoField
          label={t('insurance.riskTreatmentRecordsKept')}
          value={form.riskTreatmentRecordsKept}
          onChange={(v) => set('riskTreatmentRecordsKept', v)}
          required
          t={t}
        />
        <Field label={t('insurance.riskLossesLast24Months')}>
          <Textarea value={form.riskLossesLast24Months} onChange={(e) => set('riskLossesLast24Months', e.target.value)} rows={2} placeholder="State cause and date of death in each case" />
        </Field>
        <Field label={t('insurance.riskPreviousClaims')}>
          <Textarea value={form.riskPreviousClaims} onChange={(e) => set('riskPreviousClaims', e.target.value)} rows={2} placeholder="Amount(s) and name of insurer" />
        </Field>
        <Field label={t('insurance.riskVaccinations')}>
          <Textarea value={form.riskVaccinations} onChange={(e) => set('riskVaccinations', e.target.value)} rows={2} />
        </Field>
        <Field label={t('insurance.riskPurchaseDistanceKm')}>
          <Input type="number" value={form.riskPurchaseDistanceKm} onChange={(e) => set('riskPurchaseDistanceKm', e.target.value)} placeholder="km" />
        </Field>
        <Field label={t('insurance.riskOtherUninsuredAnimals')}>
          <Textarea value={form.riskOtherUninsuredAnimals} onChange={(e) => set('riskOtherUninsuredAnimals', e.target.value)} rows={2} placeholder="Type, breed, identification, number, value" />
        </Field>
        {form.riskOtherUninsuredAnimals.trim() && (
          <Field label={t('insurance.riskReasonUninsured')}>
            <Textarea value={form.riskReasonUninsured} onChange={(e) => set('riskReasonUninsured', e.target.value)} rows={2} />
          </Field>
        )}
        <Field label={t('insurance.riskAdditionalDisclosures')}>
          <Textarea value={form.riskAdditionalDisclosures} onChange={(e) => set('riskAdditionalDisclosures', e.target.value)} rows={3} placeholder={t('insurance.riskAdditionalDisclosuresHint')} />
        </Field>
      </CardContent>
    </Card>
  );
}

function CoverStep({ form, set, t, totalSumInsured }: StepProps & { totalSumInsured: number }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <Shield className="h-4 w-4" />
          {t('insurance.coverDetails')}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('insurance.coverStart')} required>
            <Input type="date" value={form.coverStart} onChange={(e) => set('coverStart', e.target.value)} />
          </Field>
          <Field label={t('insurance.coverEnd')} required>
            <Input type="date" value={form.coverEnd} onChange={(e) => set('coverEnd', e.target.value)} />
          </Field>
        </div>
        <div className="rounded-lg border border-border p-3 space-y-2">
          <p className="text-sm font-medium">{t('insurance.requestedExtensions')}</p>
          <p className="text-xs text-muted-foreground">{t('insurance.extensionsHint')}</p>
          <label className="flex items-center gap-2">
            <Checkbox checked={form.coverExtensionTheft} onCheckedChange={(v) => set('coverExtensionTheft', !!v)} />
            <span className="text-sm">{t('insurance.extensionTheft')}</span>
          </label>
          <label className="flex items-center gap-2">
            <Checkbox checked={form.coverExtensionTransit} onCheckedChange={(v) => set('coverExtensionTransit', !!v)} />
            <span className="text-sm">{t('insurance.extensionTransit')}</span>
          </label>
          <label className="flex items-center gap-2">
            <Checkbox checked={form.coverExtensionCalving} onCheckedChange={(v) => set('coverExtensionCalving', !!v)} />
            <span className="text-sm">{t('insurance.extensionCalving')}</span>
          </label>
        </div>
        <div className="flex justify-between items-center pt-2 border-t">
          <span className="text-sm text-muted-foreground">{t('insurance.totalSumInsured')}</span>
          <span className="font-bold text-lg">KES {totalSumInsured.toLocaleString()}</span>
        </div>
      </CardContent>
    </Card>
  );
}

function DeclarationStep({ form, set, t }: StepProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <ClipboardCheck className="h-4 w-4" />
          {t('insurance.declarations')}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <label className="flex items-start gap-2">
          <Checkbox checked={form.declConfirmed} onCheckedChange={(v) => set('declConfirmed', !!v)} />
          <span className="text-sm">{t('insurance.declarationTruth')}</span>
        </label>
        <label className="flex items-start gap-2">
          <Checkbox checked={form.declConsent} onCheckedChange={(v) => set('declConsent', !!v)} />
          <span className="text-sm">{t('insurance.declarationConsent')}</span>
        </label>
        <div className="grid grid-cols-2 gap-3 pt-2">
          <Field label={t('insurance.acceptedBy')} required>
            <Input value={form.declAcceptedBy} onChange={(e) => set('declAcceptedBy', e.target.value)} />
          </Field>
          <Field label={t('insurance.capacity')} required>
            <Input value={form.declCapacity} onChange={(e) => set('declCapacity', e.target.value)} placeholder="Owner / Manager" />
          </Field>
        </div>
        <div className="rounded-lg bg-muted/50 px-3 py-2 flex items-start gap-2">
          <AlertCircle className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
          <p className="text-xs text-muted-foreground">{t('insurance.noPremiumNote')}</p>
        </div>
      </CardContent>
    </Card>
  );
}

function ReviewScreen({
  form, animalEntries, totalSumInsured, t,
}: {
  form: FormData;
  animalEntries: AnimalEntry[];
  totalSumInsured: number;
  t: (k: string, params?: Record<string, string>) => string;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('insurance.reviewAndSubmit')}</CardTitle>
        <CardDescription>{t('insurance.reviewHint')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ReviewSection label={t('insurance.proposerName')} value={form.proposerName} />
        <ReviewSection label={t('insurance.proposerKraPin')} value={form.proposerKraPin} />
        <ReviewSection label={t('insurance.proposerPhone')} value={form.proposerPhone} />
        <ReviewSection label={t('insurance.proposerEmail')} value={form.proposerEmail} />
        <ReviewSection label={t('insurance.farmLocation')} value={form.farmLocation} />
        <ReviewSection label={t('insurance.animalsToInsure')} value={`${animalEntries.length} animal(s)`} />
        <ReviewSection label={t('insurance.totalSumInsured')} value={`KES ${totalSumInsured.toLocaleString()}`} />
        <ReviewSection label={t('insurance.vetName')} value={form.vetName} />
        <ReviewSection label={t('insurance.coverStart')} value={form.coverStart} />
        <ReviewSection label={t('insurance.coverEnd')} value={form.coverEnd} />
        <ReviewSection
          label={t('insurance.requestedExtensions')}
          value={[
            form.coverExtensionTheft && t('insurance.extensionTheft'),
            form.coverExtensionTransit && t('insurance.extensionTransit'),
            form.coverExtensionCalving && t('insurance.extensionCalving'),
          ].filter(Boolean).join(', ') || '—'}
        />
        <ReviewSection label={t('insurance.acceptedBy')} value={form.declAcceptedBy} />
        <ReviewSection label={t('insurance.capacity')} value={form.declCapacity} />
      </CardContent>
    </Card>
  );
}

// --- Helper components ---

function Field({
  label, required, small, children,
}: {
  label: string;
  required?: boolean;
  small?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={small ? 'space-y-1' : 'space-y-1.5'}>
      <Label className={cn('text-xs', small && 'text-[11px]')}>
        {label}{required && <span className="text-destructive ml-0.5">*</span>}
      </Label>
      {children}
    </div>
  );
}

function YesNoField({
  label, value, onChange, required, t,
}: {
  label: string;
  value: YesNo;
  onChange: (v: YesNo) => void;
  required?: boolean;
  t: (k: string, params?: Record<string, string>) => string;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs">
        {label}{required && <span className="text-destructive ml-0.5">*</span>}
      </Label>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => onChange('yes')}
          className={cn(
            'px-3 py-1.5 rounded-md text-sm border transition-colors',
            value === 'yes' ? 'border-primary bg-primary/10 text-primary font-medium' : 'border-border text-muted-foreground hover:bg-muted/50',
          )}
        >
          {t('common.yes')}
        </button>
        <button
          type="button"
          onClick={() => onChange('no')}
          className={cn(
            'px-3 py-1.5 rounded-md text-sm border transition-colors',
            value === 'no' ? 'border-primary bg-primary/10 text-primary font-medium' : 'border-border text-muted-foreground hover:bg-muted/50',
          )}
        >
          {t('common.no')}
        </button>
      </div>
    </div>
  );
}

function ReviewSection({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 text-sm">
      <span className="text-muted-foreground shrink-0">{label}</span>
      <span className="font-medium text-right">{value || '—'}</span>
    </div>
  );
}

function SandboxWarning({ t, products }: { t: (k: string) => string; products: InsuranceProduct[] }) {
  const isSandbox = products.some((p) => p.name.includes('Mock'));
  if (!isSandbox) return null;
  return (
    <div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/5 px-3 py-2">
      <AlertCircle className="h-4 w-4 text-warning shrink-0 mt-0.5" />
      <p className="text-xs text-muted-foreground">{t('insurance.sandboxWarning')}</p>
    </div>
  );
}
