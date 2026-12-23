'use client';
import { useState } from 'react';
import { AlertTriangle, Bike, Loader2 } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { usePreferences } from '@/lib/preferences-context';
import { DRIVER_VEHICLE_TYPES, registerAsDriver, vehicleLabelKey, type DriverVehicleType } from '@/lib/marketplace';
import { KENYA_COUNTIES, townsForCounty } from '@/lib/kenya-locations';
import { userFacingError } from './proof-utils';
const EMPTY_REGISTRATION = {
  fullName: '',
  phone: '',
  email: '',
  vehicleType: 'MOTORBIKE' as DriverVehicleType,
  vehicleRegistration: '',
  vehicleCapacity: '',
  baseTown: '',
  baseCounty: '',
  idNumber: '',
  licenceNumber: '',
  acceptsTracking: false,
};

export function DriverRegistration({ load, online }: { load: () => Promise<void>; online: boolean }) {
  const { t } = usePreferences();
  const [form, setForm] = useState(EMPTY_REGISTRATION);
  const [kycFiles, setKycFiles] = useState<{ idFront: File | null; idBack: File | null; licence: File | null; logbook: File | null; vehiclePhoto: File | null; selfie: File | null }>({ idFront: null, idBack: null, licence: null, logbook: null, vehiclePhoto: null, selfie: null });
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const register = async () => {
    if (!online || busy) return;
    setFormError('');
    const digits = form.phone.replace(/\D/g, '');
    const normalizedPhone = digits.startsWith('0') ? `254${digits.slice(1)}`
      : digits.startsWith('254') ? digits : `254${digits}`;
    const isMotorVehicle = form.vehicleType !== 'BICYCLE';
    const plate = form.vehicleRegistration.toUpperCase().replace(/\s+/g, ' ').trim();
    if (form.fullName.trim().length < 2) return setFormError(t('mp.drv.reg.legalName'));
    if (!/^254[17]\d{8}$/.test(normalizedPhone)) return setFormError(t('mp.drv.reg.phone'));
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) return setFormError(t('mp.drv.reg.email'));
    if (!/^\d{7,8}$/.test(form.idNumber.trim())) return setFormError(t('mp.drv.reg.id'));
    if (isMotorVehicle && !/^K[A-Z]{2}\s?\d{3}[A-Z]$/.test(plate)) return setFormError(t('mp.drv.reg.plate'));
    if (isMotorVehicle && !/^[A-Z0-9/-]{5,20}$/i.test(form.licenceNumber.trim())) return setFormError(t('mp.drv.reg.licence'));
    if (!form.baseCounty || !form.baseTown) return setFormError(t('mp.drv.reg.base'));
    const capacity = Number(form.vehicleCapacity);
    if (!form.vehicleCapacity || !Number.isFinite(capacity) || capacity <= 0) return setFormError(t('mp.drv.reg.capacity'));
    if (!kycFiles.idFront || !kycFiles.idBack || !kycFiles.vehiclePhoto || !kycFiles.selfie) return setFormError(t('mp.drv.reg.photos'));
    const imageTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (![kycFiles.vehiclePhoto, kycFiles.selfie].every((file) => file && imageTypes.includes(file.type))) return setFormError(t('mp.drv.reg.imageTypes'));
    if (isMotorVehicle && (!kycFiles.licence || !kycFiles.logbook)) return setFormError(t('mp.drv.reg.licenceDocs'));
    const allFiles = Object.values(kycFiles).filter((file): file is File => file instanceof File);
    if (allFiles.some(file => file.size > 10 * 1024 * 1024)) return setFormError(t('mp.drv.reg.fileSize'));
    if (allFiles.some(file => !['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(file.type))) return setFormError(t('mp.drv.reg.fileType'));
    setBusy('register');
    const uploadedDocuments: { document_type: string; storage_path: string }[] = [];
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Please sign in again before submitting your application.');
      const uploadDocument = async (kind: string, file: File | null) => {
        if (!file) return;
        const mimeExtensions: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
        const extension = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || mimeExtensions[file.type] || 'bin';
        const path = `${user.id}/${kind}-${crypto.randomUUID()}.${extension}`;
        const { error } = await supabase.storage.from('driver-kyc').upload(path, file, {
          contentType: file.type, upsert: false,
        });
        if (error) throw error;
        uploadedDocuments.push({ document_type: kind, storage_path: path });
      };
      await uploadDocument('national-id-front', kycFiles.idFront);
      await uploadDocument('national-id-back', kycFiles.idBack);
      await uploadDocument('driving-licence', kycFiles.licence);
      await uploadDocument('vehicle-logbook', kycFiles.logbook);
      await uploadDocument('vehicle-photo', kycFiles.vehiclePhoto);
      await uploadDocument('driver-selfie', kycFiles.selfie);
      const registeredDriver = await registerAsDriver({
        fullName: form.fullName.trim(),
        phone: `+${normalizedPhone}`,
        email: form.email.trim() || null,
        vehicleType: form.vehicleType,
        vehicleRegistration: isMotorVehicle ? plate : null,
        vehicleCapacityKg: capacity,
        baseTown: form.baseTown,
        baseCounty: form.baseCounty,
        idNumber: form.idNumber.trim(),
        licenceNumber: isMotorVehicle ? form.licenceNumber.trim().toUpperCase() : null,
        acceptsTracking: form.acceptsTracking,
      });
      const { data: { user: currentUser } } = await supabase.auth.getUser();
      if (!currentUser) throw new Error('Your session expired. Please sign in again.');
      const { error: documentError } = await supabase.from('driver_kyc_documents').insert(
        uploadedDocuments.map((document) => ({
          driver_id: registeredDriver.id,
          uploaded_by: currentUser.id,
          document_type: document.document_type,
          storage_path: document.storage_path,
        }))
      );
      if (documentError) throw documentError;
      toast.success(t('mp.drv.reg.submitted'));
      setKycFiles({ idFront: null, idBack: null, licence: null, logbook: null, vehiclePhoto: null, selfie: null });
      await load();
    } catch (error) {
      if (uploadedDocuments.length) await supabase.storage.from('driver-kyc').remove(uploadedDocuments.map((document) => document.storage_path));
      setFormError(userFacingError(error, t('mp.drv.registerFailed')));
    }
    setBusy(null);
  };

  return (
      <div className="mx-auto max-w-4xl space-y-5">
        <div className="rounded-2xl border bg-card p-5 shadow-sm">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-primary">2 / 3</p>
          <h1 className="flex items-center gap-2 font-display text-2xl font-bold">
            <Bike className="h-6 w-6 text-primary" />
            {t('mp.drv.registerTitle')}
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">{t('mp.drv.registerBody')}</p>
        </div>

        {formError && (
          <Card className="border-destructive/30 bg-destructive/5" role="alert">
            <CardContent className="flex items-center gap-3 p-4">
              <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" aria-hidden />
              <p className="flex-1 text-sm text-destructive">{formError}</p>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardContent className="space-y-4 p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="drv-name">{t('mp.drv.fullName')}</Label>
                <Input
                  id="drv-name"
                  name="name"
                  autoComplete="name"
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="drv-phone">{t('mp.drv.phone')}</Label>
                <Input
                  id="drv-phone"
                  name="phone"
                  autoComplete="tel"
                  inputMode="tel"
                  placeholder="0712 345 678 or +254 712 345 678"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="drv-email">{t('mp.drv.email')}</Label>
                <Input
                  id="drv-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  spellCheck={false}
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
                <p className="text-xs text-muted-foreground">{t('mp.drv.emailHint')}</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="drv-vehicle">{t('mp.drv.vehicleType')}</Label>
                <Select
                  value={form.vehicleType}
                  onValueChange={(v) => setForm({ ...form, vehicleType: v as DriverVehicleType })}
                >
                  <SelectTrigger id="drv-vehicle">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DRIVER_VEHICLE_TYPES.map((v) => (
                      <SelectItem key={v} value={v}>{t(vehicleLabelKey(v))}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="drv-cap">{t('mp.drv.vehicleCapacity')}</Label>
                <Input
                  id="drv-cap"
                  name="vehicle-capacity"
                  type="number"
                  min="0.1"
                  step="0.1"
                  autoComplete="off"
                  placeholder="500"
                  value={form.vehicleCapacity}
                  onChange={(e) => setForm({ ...form, vehicleCapacity: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="drv-county">{t('mp.drv.baseCounty')}</Label>
                <Select
                  value={form.baseCounty}
                  onValueChange={(v) => setForm({ ...form, baseCounty: v, baseTown: '' })}
                >
                  <SelectTrigger id="drv-county"><SelectValue placeholder={t('mp.drv.ui.chooseCounty')} /></SelectTrigger>
                  <SelectContent>
                    {KENYA_COUNTIES.map((c) => (
                      <SelectItem key={c} value={c}>{c}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="drv-town">{t('mp.drv.baseTown')}</Label>
                <Select
                  value={form.baseTown}
                  onValueChange={(v) => setForm({ ...form, baseTown: v })}
                  disabled={!form.baseCounty}
                >
                  <SelectTrigger id="drv-town"><SelectValue placeholder={form.baseCounty ? t('mp.drv.ui.chooseTown') : t('mp.drv.ui.chooseCountyFirst')} /></SelectTrigger>
                  <SelectContent>
                    {townsForCounty(form.baseCounty).map((tw) => (
                      <SelectItem key={tw} value={tw}>{tw}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="drv-id">{t('mp.drv.idNumber')}</Label>
                <Input id="drv-id" name="id-number" inputMode="numeric" maxLength={8}
                  placeholder="12345678" value={form.idNumber}
                  onChange={(e) => setForm({ ...form, idNumber: e.target.value.replace(/\\D/g, '').slice(0, 8) })} />
              </div>
              {form.vehicleType !== 'BICYCLE' && (
                <div className="space-y-1.5">
                  <Label htmlFor="drv-licence">{t('mp.drv.licenceNumber')}</Label>
                  <Input id="drv-licence" name="licence-number" autoComplete="off"
                    placeholder={t('mp.drv.licenceNumber')} value={form.licenceNumber}
                    onChange={(e) => setForm({ ...form, licenceNumber: e.target.value.toUpperCase() })} />
                </div>
              )}
              {form.vehicleType !== 'BICYCLE' && (
                <div className="space-y-1.5">
                  <Label htmlFor="drv-reg">{t('mp.drv.vehicleRegistration')}</Label>
                  <Input id="drv-reg" name="vehicle-registration" autoComplete="off"
                    placeholder="KDA 123A" value={form.vehicleRegistration.toUpperCase()}
                    onChange={(e) => setForm({ ...form, vehicleRegistration: e.target.value.toUpperCase() })} />
                </div>
              )}
            </div>

            <div className="space-y-3 rounded-lg border p-4">
              <div>
                <h3 className="text-sm font-semibold">{t('mp.drv.reg.docs')}</h3>
                <p className="text-xs text-muted-foreground">{t('mp.drv.reg.docPrivacy')}</p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                {([
                  ['idFront', t('mp.drv.ui.doc.national-id-front'), true, 'image/jpeg,image/png,image/webp,application/pdf', undefined],
                  ['idBack', t('mp.drv.ui.doc.national-id-back'), true, 'image/jpeg,image/png,image/webp,application/pdf', undefined],
                  ['licence', t('mp.drv.ui.doc.driving-licence'), form.vehicleType !== 'BICYCLE', 'image/jpeg,image/png,image/webp,application/pdf', undefined],
                  ['logbook', t('mp.drv.ui.doc.vehicle-logbook'), form.vehicleType !== 'BICYCLE', 'image/jpeg,image/png,image/webp,application/pdf', undefined],
                  ['vehiclePhoto', t('mp.drv.ui.doc.vehicle-photo'), true, 'image/jpeg,image/png,image/webp', 'environment'],
                  ['selfie', t('mp.drv.ui.doc.driver-selfie'), true, 'image/jpeg,image/png,image/webp', 'user'],
                ] as const).filter(([, , required]) => required).map(([key, label, , accept, capture]) => (
                  <div className="space-y-1.5" key={key}>
                    <Label htmlFor={`drv-doc-${key}`}>{label} <span className="text-destructive">*</span></Label>
                    <Input id={`drv-doc-${key}`} type="file" accept={accept} capture={capture}
                      onChange={(e) => setKycFiles(prev => ({ ...prev, [key]: e.target.files?.[0] ?? null }))} />
                    {key === 'vehiclePhoto' && <p className="text-xs text-muted-foreground">{t('mp.drv.reg.vehicleHint')}</p>}
                    {key === 'selfie' && <p className="text-xs text-muted-foreground">{t('mp.drv.reg.selfieHint')}</p>}
                  </div>
                ))}
              </div>
            </div>
            <div className="flex items-start gap-3 rounded-lg border border-border bg-muted/40 p-3">
              <Switch
                checked={form.acceptsTracking}
                onCheckedChange={(v) => setForm({ ...form, acceptsTracking: v })}
                aria-label={t('mp.drv.shareLocation')}
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{t('mp.drv.shareLocation')}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {t('mp.drv.shareLocationHint')}
                </p>
              </div>
            </div>

            <Button onClick={register} disabled={!online || busy === 'register'}>
              {busy === 'register' && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              {t('mp.drv.register')}
            </Button>
          </CardContent>
        </Card>
      </div>
    );
}
