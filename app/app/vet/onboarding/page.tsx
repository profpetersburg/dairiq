'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Loader2, AlertTriangle, Check, Upload, FileText, Trash2, User, MapPin, Award,
  ClipboardCheck, ArrowLeft, ArrowRight, ShieldCheck, Clock, Stethoscope,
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
import { vetResumeStep } from '@/lib/signup-journey';
import { useFarm } from '@/lib/farm-context';
import { PartnerPendingGuide } from '@/components/app/partner-pending-guide';
import { useAuth } from '@/lib/auth-context';
import { usePreferences } from '@/lib/preferences-context';
import {
  fetchMyVetProfile, fetchVetDocuments, saveVetProfile, vetDocumentUrl, submitVetApplication,
  canEditVetProfile, vetStatusTone, docStatusTone,
  VET_DOCUMENT_TYPES, VET_AREAS_OF_PRACTICE, VET_SERVICES_OFFERED, MAX_VET_DOC_BYTES,
  type VetProfile, type VetDocument, type VetDocumentType,
} from '@/lib/vet';
import { cn } from '@/lib/utils';
import { KENYA_COUNTIES, townsForCounty } from '@/lib/kenya-locations';

type ProfileForm = {
  full_name: string;
  phone: string;
  country: string;
  county: string;
  town: string;
  registration_number: string;
  qualification: string;
  institution: string;
  year_of_qualification: string;
  specialisation: string;
  years_experience: string;
  bio: string;
  consultation_fee: string;
  availability_hours: string;
  emergency_available: boolean;
  areas: string[];
  services: string[];
};

const EMPTY_FORM: ProfileForm = {
  full_name: '',
  phone: '',
  country: 'Kenya',
  county: '',
  town: '',
  registration_number: '',
  qualification: '',
  institution: '',
  year_of_qualification: '',
  specialisation: '',
  years_experience: '',
  bio: '',
  consultation_fee: '',
  availability_hours: '',
  emergency_available: false,
  areas: [],
  services: [],
};

const STEPS = [
  { key: 'vet.onb.stepProfile', icon: User },
  { key: 'vet.onb.stepDocuments', icon: FileText },
  { key: 'vet.onb.stepReview', icon: ClipboardCheck },
];

export default function VetOnboardingPage() {
  const { t } = usePreferences();
  const { user } = useAuth();
  const { refreshFarms } = useFarm();

  const [step, setStep] = useState(0);
  const resumeKey=useRef<string|null>(null);
  const [profile, setProfile] = useState<VetProfile | null>(null);
  const [documents, setDocuments] = useState<VetDocument[]>([]);
  const [form, setForm] = useState<ProfileForm>(EMPTY_FORM);
  const [docType, setDocType] = useState<VetDocumentType>('REGISTRATION_CERTIFICATE');
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    (async () => {
      try {
        const p = await fetchMyVetProfile();
        setProfile(p);
        if (p?.verification_status === 'PENDING' || p?.verification_status === 'UNDER_REVIEW') setStep(2);
        if (p) {
          setForm({
            full_name: p.full_name ?? '',
            phone: p.phone ?? '',
            country: p.country ?? 'Kenya',
            county: p.county ?? '',
            town: p.town ?? '',
            registration_number: p.registration_number ?? '',
            qualification: p.qualification ?? '',
            institution: p.institution ?? '',
            year_of_qualification: p.year_of_qualification ? String(p.year_of_qualification) : '',
            specialisation: p.specialisation ?? '',
            years_experience: p.years_experience != null ? String(p.years_experience) : '',
            bio: p.bio ?? '',
            consultation_fee: p.consultation_fee != null ? String(p.consultation_fee) : '',
            availability_hours: p.availability_hours ?? '',
            emergency_available: p.emergency_available,
            areas: p.areas_of_practice ?? [],
            services: p.services_offered ?? [],
          });
          const docs=await fetchVetDocuments(p.id);
          setDocuments(docs);
          const key=p.id+':'+p.verification_status;
          if(resumeKey.current!==key){resumeKey.current=key;setStep(vetResumeStep(p.verification_status,Boolean(p.full_name?.trim()&&p.registration_number?.trim()&&p.qualification?.trim()&&p.county?.trim()),docs.some(d=>d.status!=='REJECTED')));}
        }
      } catch {
        setError(t('vet.onb.loadFailed'));
      }
      setLoading(false);
    })();
  }, [user, t]);

  const profileId = profile?.id ?? null;

  const saveDetails = async (): Promise<boolean> => {
    setError('');
    if (!form.full_name.trim() || !form.registration_number.trim() || !form.county.trim() || !form.qualification.trim()) {
      setError(t('vet.onb.required'));
      return false;
    }
    setSaving(true);
    try {
      const saved = await saveVetProfile({
        user_id: user!.id,
        full_name: form.full_name.trim(),
        phone: form.phone.trim() || null,
        country: form.country.trim() || 'Kenya',
        county: form.county.trim(),
        town: form.town.trim() || null,
        registration_number: form.registration_number.trim(),
        qualification: form.qualification.trim(),
        institution: form.institution.trim() || null,
        year_of_qualification: form.year_of_qualification ? Number(form.year_of_qualification) : null,
        specialisation: form.specialisation.trim() || null,
        years_experience: form.years_experience ? Number(form.years_experience) : null,
        bio: form.bio.trim() || null,
        consultation_fee: form.consultation_fee ? Number(form.consultation_fee) : null,
        availability_hours: form.availability_hours.trim() || null,
        emergency_available: form.emergency_available,
        areas_of_practice: form.areas,
        services_offered: form.services,
      });
      setProfile(saved);
      await refreshFarms();
      toast.success(t('vet.onb.detailsSaved'));
      return true;
    } catch {
      setError(t('vet.onb.saveFailed'));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const uploadDocument = async (file: File) => {
    if (file.size > MAX_VET_DOC_BYTES) {
      toast.error(t('vet.onb.uploadFailed'));
      return;
    }
    setUploading(true);
    try {
      // The profile row must exist first: the storage policy scopes writes to its id.
      let pid = profileId;
      if (!pid) {
        const saved = await saveVetProfile({ user_id: user!.id });
        setProfile(saved);
        pid = saved.id;
      }
      const ext = file.name.split('.').pop()?.toLowerCase() ?? 'pdf';
      const path = `${pid}/${crypto.randomUUID()}.${ext}`;
      const { error: uploadError } = await supabase.storage
        .from('vet-documents')
        .upload(path, file, { upsert: false, contentType: file.type });
      if (uploadError) throw uploadError;

      await supabase.from('veterinarian_documents').insert({
        veterinarian_profile_id: pid,
        document_type: docType,
        storage_path: path,
        file_name: file.name,
        mime_type: file.type,
        file_size_bytes: file.size,
      });
      setDocuments(await fetchVetDocuments(pid));
      toast.success(t('vet.onb.uploaded'));
    } catch {
      toast.error(t('vet.onb.uploadFailed'));
    } finally {
      setUploading(false);
    }
  };

  const removeDocument = async (doc: VetDocument) => {
    try {
      await supabase.from('veterinarian_documents').delete().eq('id', doc.id);
      await supabase.storage.from('vet-documents').remove([doc.storage_path]);
      if (profileId) setDocuments(await fetchVetDocuments(profileId));
      toast.success(t('vet.onb.documentRemoved'));
    } catch {
      toast.error(t('vet.onb.saveFailed'));
    }
  };

  const submit = async () => {
    if (!user || !profileId) return;
    setError('');
    setSubmitting(true);
    try {
      const updated = await submitVetApplication(user.id);
      setProfile(updated);
      setStep(2);
      await refreshFarms();
      toast.success(t('vet.onb.submitted'));
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t('vet.onb.submitFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const isEditable = canEditVetProfile(profile?.verification_status);
  const isSubmitted = profile && !isEditable && profile.verification_status !== 'REJECTED';
  const docApproved = documents.some((d) => d.status !== 'REJECTED');
  const missing: string[] = [];
  if (!form.full_name.trim()) missing.push(t('vet.onb.stepProfile'));
  if (!docApproved) missing.push(t('vet.onb.stepDocuments'));

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold">{t('vet.onb.title')}</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">{t('vet.onb.subtitle')}</p>
      </div>

      {profile&&(profile.verification_status==='PENDING'||profile.verification_status==='UNDER_REVIEW')&&<PartnerPendingGuide role="veterinarian" id={profile.id} status={profile.verification_status}/>}
      {isSubmitted && (
        <Card className="border-border">
          <CardContent className="flex flex-wrap items-center gap-3 p-4">
            <Badge variant="outline" className={cn('text-xs', vetStatusTone(profile.verification_status))}>
              {t(`vet.status.${profile.verification_status}`)}
            </Badge>
            <p className="flex-1 text-sm text-muted-foreground">
              {profile.verification_status === 'APPROVED'
                ? t('vet.onb.approvedBody')
                : profile.verification_status === 'SUSPENDED'
                  ? profile.rejection_reason || t('vet.onb.suspendedBody')
                  : profile.verification_status === 'DEACTIVATED'
                    ? profile.rejection_reason || t('vet.onb.deactivatedBody')
                    : t('vet.onb.submittedBody')}
            </p>
            {profile.verification_status==='APPROVED'?<Button asChild variant="outline"><Link href="/app/vet">Open vet workspace</Link></Button>:<Button variant="outline" onClick={()=>void fetchMyVetProfile().then(async p=>{setProfile(p);await refreshFarms()}).catch(()=>setError(t('vet.onb.loadFailed')))}>Check verification status</Button>}
          </CardContent>
        </Card>
      )}

      {profile?.verification_status === 'REJECTED' && (
        <Card className="border-danger-500/25 bg-danger-50">
          <CardContent className="flex items-start gap-2.5 p-4">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-danger-600" />
            <p className="text-sm text-danger-700">{profile.rejection_reason || t('vet.onb.rejectedBody')}</p>
          </CardContent>
        </Card>
      )}

      <div className="flex items-center gap-2">
        {STEPS.map((s, index) => {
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
                aria-label={t(s.key)}
              >
                {done ? <Check className="h-4 w-4" /> : <Icon className="h-4 w-4" />}
              </button>
              <span
                className={cn(
                  'hidden truncate text-xs sm:block',
                  active ? 'font-medium text-foreground' : 'text-muted-foreground'
                )}
              >
                {t(s.key)}
              </span>
              {index < STEPS.length - 1 && (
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
            <CardTitle className="text-base">{t('vet.onb.profileTitle')}</CardTitle>
            <p className="text-sm text-muted-foreground">{t('vet.onb.profileBody')}</p>
          </CardHeader>
          <CardContent className="space-y-4">
            <fieldset disabled={!isEditable} className="space-y-4 disabled:opacity-60">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="v-name">{t('vet.onb.fullName')}</Label>
                  <Input
                    id="v-name"
                    value={form.full_name}
                    onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="v-phone">{t('vet.onb.phone')}</Label>
                  <Input
                    id="v-phone"
                    inputMode="tel"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="v-reg">{t('vet.onb.registrationNumber')}</Label>
                  <Input
                    id="v-reg"
                    value={form.registration_number}
                    onChange={(e) => setForm({ ...form, registration_number: e.target.value })}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="v-country">{t('vet.onb.country')}</Label>
                  <Input
                    id="v-country"
                    value={form.country}
                    onChange={(e) => setForm({ ...form, country: e.target.value })}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="v-county">{t('vet.onb.county')}</Label>
                  <Select
                    value={form.county}
                    onValueChange={(v) => setForm({ ...form, county: v, town: '' })}
                    disabled={!isEditable}
                  >
                    <SelectTrigger id="v-county"><SelectValue placeholder={t('vet.onb.selectCounty')} /></SelectTrigger>
                    <SelectContent>
                      {KENYA_COUNTIES.map((c) => (
                        <SelectItem key={c} value={c}>{c}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="v-town">{t('vet.onb.town')}</Label>
                  <Select
                    value={form.town}
                    onValueChange={(v) => setForm({ ...form, town: v })}
                    disabled={!isEditable || !form.county}
                  >
                    <SelectTrigger id="v-town">
                      <SelectValue placeholder={form.county ? t('vet.onb.selectTown') : t('vet.onb.selectCountyFirst')} />
                    </SelectTrigger>
                    <SelectContent>
                      {townsForCounty(form.county).map((tw) => (
                        <SelectItem key={tw} value={tw}>{tw}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="v-qual">{t('vet.onb.qualification')}</Label>
                  <Input
                    id="v-qual"
                    value={form.qualification}
                    onChange={(e) => setForm({ ...form, qualification: e.target.value })}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="v-inst">{t('vet.onb.institution')}</Label>
                  <Input
                    id="v-inst"
                    value={form.institution}
                    onChange={(e) => setForm({ ...form, institution: e.target.value })}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="v-year">{t('vet.onb.yearQualified')}</Label>
                  <Input
                    id="v-year"
                    inputMode="numeric"
                    value={form.year_of_qualification}
                    onChange={(e) => setForm({ ...form, year_of_qualification: e.target.value })}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="v-exp">{t('vet.onb.yearsExperience')}</Label>
                  <Input
                    id="v-exp"
                    inputMode="numeric"
                    value={form.years_experience}
                    onChange={(e) => setForm({ ...form, years_experience: e.target.value })}
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="v-spec">{t('vet.onb.specialisation')}</Label>
                  <Input
                    id="v-spec"
                    value={form.specialisation}
                    onChange={(e) => setForm({ ...form, specialisation: e.target.value })}
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="v-bio">{t('vet.onb.bio')}</Label>
                  <Textarea
                    id="v-bio"
                    rows={3}
                    value={form.bio}
                    onChange={(e) => setForm({ ...form, bio: e.target.value })}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="v-fee">{t('vet.onb.consultationFee')}</Label>
                  <Input
                    id="v-fee"
                    inputMode="decimal"
                    value={form.consultation_fee}
                    onChange={(e) => setForm({ ...form, consultation_fee: e.target.value })}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="v-hours">{t('vet.onb.availability')}</Label>
                  <Input
                    id="v-hours"
                    value={form.availability_hours}
                    onChange={(e) => setForm({ ...form, availability_hours: e.target.value })}
                    placeholder={t('vet.onb.availabilityHint')}
                  />
                </div>
              </div>

              <ToggleRow
                checked={form.emergency_available}
                onChange={(v) => setForm({ ...form, emergency_available: v })}
                label={t('vet.onb.emergency')}
              />

              <ChipPicker
                label={t('vet.onb.areas')}
                options={[...VET_AREAS_OF_PRACTICE]}
                selected={form.areas}
                onToggle={(v) =>
                  setForm({
                    ...form,
                    areas: form.areas.includes(v) ? form.areas.filter((a) => a !== v) : [...form.areas, v],
                  })
                }
              />

              <ChipPicker
                label={t('vet.onb.services')}
                options={[...VET_SERVICES_OFFERED]}
                selected={form.services}
                onToggle={(v) =>
                  setForm({
                    ...form,
                    services: form.services.includes(v) ? form.services.filter((a) => a !== v) : [...form.services, v],
                  })
                }
              />
            </fieldset>
          </CardContent>
          <div className="flex justify-end border-t border-border p-4">
            <Button
              onClick={async () => {
                if (await saveDetails()) setStep(1);
              }}
              disabled={saving || !isEditable}
            >
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t('vet.onb.saveDetails')}
            </Button>
          </div>
        </Card>
      )}

      {step === 1 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('vet.onb.documentsTitle')}</CardTitle>
            <p className="text-sm text-muted-foreground">{t('vet.onb.documentsBody')}</p>
          </CardHeader>
          <CardContent className="space-y-4">
            {isEditable ? (
              <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                <div className="space-y-1.5">
                  <Label>{t('vet.onb.documentType')}</Label>
                  <Select value={docType} onValueChange={(v) => setDocType(v as VetDocumentType)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {VET_DOCUMENT_TYPES.map((type) => (
                        <SelectItem key={type} value={type}>
                          {t(`vet.docType.${type}`)}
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
                    {uploading ? t('vet.onb.uploading') : t('vet.onb.upload')}
                  </span>
                </label>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{t('vet.onb.lockedDocuments')}</p>
            )}

            <div className="space-y-2">
              <p className="text-sm font-medium">{t('vet.onb.yourDocuments')}</p>
              {documents.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">
                  {t('vet.onb.noDocuments')}
                </p>
              ) : (
                documents.map((doc) => (
                  <div
                    key={doc.id}
                    className="flex flex-wrap items-center gap-3 rounded-lg border border-border p-3"
                  >
                    <FileText className="h-5 w-5 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{t(`vet.docType.${doc.document_type}`)}</p>
                      <p className="truncate text-xs text-muted-foreground">{doc.file_name}</p>
                    </div>
                    <Badge variant="outline" className={cn('text-xs', docStatusTone(doc.status))}>
                      {t(`vet.docStatus.${doc.status}`)}
                    </Badge>
                    <div className="flex items-center gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={async () => {
                          const url = await vetDocumentUrl(doc.storage_path);
                          if (url) window.open(url, '_blank', 'noopener');
                          else toast.error(t('vet.onb.loadFailed'));
                        }}
                      >
                        {t('vet.onb.viewDocument')}
                      </Button>
                      {isEditable && doc.status !== 'APPROVED' && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-muted-foreground hover:text-destructive"
                          onClick={() => removeDocument(doc)}
                          aria-label={t('vet.onb.removeDocument')}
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
              {t('vet.onb.back')}
            </Button>
            <Button
              onClick={() => {
                if (documents.length === 0) {
                  setError(t('vet.onb.needOneDocument'));
                  return;
                }
                setError('');
                setStep(2);
              }}
            >
              {t('vet.onb.next')}
              <ArrowRight className="ml-1.5 h-4 w-4" />
            </Button>
          </div>
        </Card>
      )}

      {step === 2 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('vet.onb.reviewTitle')}</CardTitle>
            <p className="text-sm text-muted-foreground">{t('vet.onb.reviewBody')}</p>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="rounded-lg border border-border p-3">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {t('vet.onb.reviewProfile')}
              </p>
              <p className="mt-1.5 text-sm font-medium">{form.full_name}</p>
              <p className="text-xs text-muted-foreground">
                {form.county}{form.town ? ` · ${form.town}` : ''}
              </p>
              {form.registration_number && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {t('vet.onb.registrationNumber')}: {form.registration_number}
                </p>
              )}
              {form.qualification && (
                <p className="text-xs text-muted-foreground">
                  {form.qualification}
                  {form.institution ? ` · ${form.institution}` : ''}
                </p>
              )}
            </div>

            <div className="rounded-lg border border-border p-3">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {t('vet.onb.reviewDocuments')}
              </p>
              <p className="mt-1.5 text-sm">
                {documents.length > 0
                  ? documents.map((d) => t(`vet.docType.${d.document_type}`)).join(', ')
                  : t('vet.onb.noDocuments')}
              </p>
            </div>

            {missing.length > 0 && (
              <div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/5 px-3 py-2.5">
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                <p className="text-xs text-warning">
                  {t('vet.onb.missing', { fields: missing.join(', ') })}
                </p>
              </div>
            )}

            {isEditable && (
              <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2.5">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                <p className="text-xs text-muted-foreground">{t('vet.onb.reviewHint')}</p>
              </div>
            )}

            <div className="flex justify-between border-t border-border pt-4">
              <Button variant="ghost" onClick={() => setStep(1)}>
                <ArrowLeft className="mr-1.5 h-4 w-4" />
                {t('vet.onb.back')}
              </Button>
              <Button
                onClick={submit}
                disabled={submitting || missing.length > 0 || !isEditable}
              >
                {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {submitting
                  ? t('vet.onb.submitting')
                  : profile?.verification_status === 'REJECTED'
                    ? t('vet.onb.resubmit')
                    : t('vet.onb.submit')}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function ToggleRow({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex items-start gap-2.5 rounded-lg border border-border p-3">
      <input
        type="checkbox"
        className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="text-sm text-muted-foreground">{label}</span>
    </label>
  );
}

function ChipPicker({
  label, options, selected, onToggle,
}: {
  label: string;
  options: string[];
  selected: string[];
  onToggle: (v: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => onToggle(option)}
            aria-pressed={selected.includes(option)}
            className={cn(
              'rounded-full border px-3 py-1.5 text-xs transition-colors',
              selected.includes(option)
                ? 'border-primary bg-primary/10 text-primary'
                : 'border-border text-muted-foreground hover:bg-muted/60'
            )}
          >
            {option}
          </button>
        ))}
      </div>
    </div>
  );
}

