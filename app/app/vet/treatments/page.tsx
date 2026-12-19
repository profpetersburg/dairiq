'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ClipboardList, Syringe, Loader2, CalendarClock } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { toast } from 'sonner';
import { useAuth } from '@/lib/auth-context';
import { usePreferences } from '@/lib/preferences-context';
import {
  fetchMyVetFarms,
  fetchVetTreatments,
  recordTreatmentAdministration,
  type VetTreatmentRecord,
} from '@/lib/vet';

export default function VetTreatmentAdministrationPage() {
  const { user } = useAuth();
  const { t } = usePreferences();
  const [treatments, setTreatments] = useState<VetTreatmentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<VetTreatmentRecord | null>(null);
  const [administeredAt, setAdministeredAt] = useState(new Date().toISOString().slice(0, 16));
  const [doseGiven, setDoseGiven] = useState('');
  const [doseUnit, setDoseUnit] = useState('');
  const [batch, setBatch] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const farms = await fetchMyVetFarms(user.id);
      const acceptedIds = farms.filter((farm) => farm.status === 'ACCEPTED').map((farm) => farm.farm_id);
      setTreatments(await fetchVetTreatments(acceptedIds));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('vet.treatments.loadFailed', 'Could not load prescribed treatments'));
    } finally {
      setLoading(false);
    }
  }, [user, t]);

  useEffect(() => { void load(); }, [load]);

  const openAdministration = (treatment: VetTreatmentRecord) => {
    setSelected(treatment);
    setAdministeredAt(new Date().toISOString().slice(0, 16));
    setDoseGiven(treatment.dosage ?? '');
    setDoseUnit('');
    setBatch(treatment.product_batch_number ?? '');
    setNotes('');
  };

  const saveAdministration = async () => {
    if (!selected) return;
    if (!administeredAt) {
      toast.error(t('vet.treatments.dateRequired', 'Enter the administration date and time'));
      return;
    }
    setSaving(true);
    try {
      await recordTreatmentAdministration({
        treatmentId: selected.id,
        administeredAt: new Date(administeredAt).toISOString(),
        doseGiven: doseGiven.trim() || undefined,
        doseUnit: doseUnit.trim() || undefined,
        productBatchNumber: batch.trim() || undefined,
        notes: notes.trim() || undefined,
      });
      toast.success(t('vet.treatments.recorded', 'Treatment administration recorded'));
      setSelected(null);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('vet.treatments.saveFailed', 'Could not record administration'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-3 sm:p-4 md:p-6">
      <div className="space-y-2">
        <Button asChild variant="ghost" size="sm" className="-ml-2">
          <Link href="/app/vet"><ArrowLeft className="mr-2 h-4 w-4" />{t('common.back', 'Back to veterinary workspace')}</Link>
        </Button>
        <div className="flex items-center gap-2">
          <Syringe className="h-6 w-6 text-leaf-700" />
          <h1 className="text-xl font-semibold text-foreground sm:text-2xl">{t('vet.treatments.title', 'Treatment administration')}</h1>
        </div>
        <p className="text-sm text-muted-foreground">{t('vet.treatments.subtitle', 'Record each dose when it is actually administered. Milk and meat withdrawal periods start from this timestamp.')}</p>
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : treatments.length === 0 ? (
        <Card><CardContent className="flex flex-col items-center py-12 text-center">
          <ClipboardList className="mb-3 h-10 w-10 text-muted-foreground" />
          <p className="font-medium">{t('vet.treatments.empty', 'No prescribed or active treatments')}</p>
          <p className="mt-1 text-sm text-muted-foreground">{t('vet.treatments.emptyBody', 'Treatments prescribed during your consultations will appear here.')}</p>
        </CardContent></Card>
      ) : (
        <div className="space-y-3">
          {treatments.map((treatment) => (
            <Card key={treatment.id}>
              <CardContent className="flex flex-wrap items-center gap-3 p-4">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{treatment.drug_name}</p>
                    <Badge variant="outline">{treatment.status}</Badge>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {treatment.farms?.name?.trim() || t('vet.treatments.farmNameUnavailable')} · {treatment.animals ? `${treatment.animals.tag} — ${treatment.animals.name}` : '—'}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {treatment.dosage ?? ''}{treatment.frequency ? ` · ${treatment.frequency}` : ''}
                    {treatment.product_manufacturer ? ` · ${treatment.product_manufacturer}` : ''}
                  </p>
                  <div className="flex flex-wrap gap-2 text-xs">
                    {treatment.withdrawal_days_milk != null && <Badge variant="secondary">{t('vet.treatments.milk', 'Milk')}: {treatment.withdrawal_days_milk} {t('common.days', 'days')}</Badge>}
                    {treatment.withdrawal_days_meat != null && <Badge variant="secondary">{t('vet.treatments.meat', 'Meat')}: {treatment.withdrawal_days_meat} {t('common.days', 'days')}</Badge>}
                  </div>
                </div>
                <Button className="min-h-11 w-full sm:w-auto" onClick={() => openAdministration(treatment)}>
                  <Syringe className="mr-2 h-4 w-4" />{t('vet.treatments.recordDose', 'Record dose')}
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={!!selected} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent className="max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] overflow-y-auto sm:max-h-[85vh] sm:w-full sm:max-w-lg">
          <DialogHeader><DialogTitle>{t('vet.treatments.recordTitle', 'Record treatment administration')}</DialogTitle></DialogHeader>
          {selected && (
            <div className="space-y-4">
              <div className="rounded-lg bg-muted p-3 text-sm">
                <p className="font-medium">{selected.drug_name}</p>
                <p className="text-muted-foreground">{selected.animals ? `${selected.animals.tag} — ${selected.animals.name}` : '—'}</p>
              </div>
              <div className="space-y-2">
                <Label>{t('vet.treatments.administeredAt', 'Date and time administered')}</Label>
                <Input type="datetime-local" value={administeredAt} onChange={(event) => setAdministeredAt(event.target.value)} />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2"><Label>{t('vet.treatments.dose', 'Dose given')}</Label><Input value={doseGiven} onChange={(event) => setDoseGiven(event.target.value)} placeholder="e.g. 10" /></div>
                <div className="space-y-2"><Label>{t('vet.treatments.unit', 'Dose unit')}</Label><Input value={doseUnit} onChange={(event) => setDoseUnit(event.target.value)} placeholder="e.g. ml" /></div>
                <div className="space-y-2 sm:col-span-2"><Label>{t('vet.treatments.batch', 'Product batch / lot')}</Label><Input value={batch} onChange={(event) => setBatch(event.target.value)} /></div>
              </div>
              <div className="space-y-2"><Label>{t('common.notes', 'Notes')}</Label><Textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={3} /></div>
              <div className="rounded-lg border border-gold-500/30 bg-gold-50 p-3 text-xs text-gold-800">
                <CalendarClock className="mr-1 inline h-4 w-4" />
                {t('vet.treatments.withdrawalNotice', 'Recording this dose will calculate separate milk and meat withdrawal periods from the administration date.')}
              </div>
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button variant="outline" onClick={() => setSelected(null)} disabled={saving}>{t('common.cancel', 'Cancel')}</Button>
                <Button onClick={saveAdministration} disabled={saving}>
                  {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{t('vet.treatments.confirm', 'Confirm administration')}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

