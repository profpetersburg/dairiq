'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, CalendarDays, ClipboardCheck, Loader2, PawPrint, ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth-context';
import { usePreferences } from '@/lib/preferences-context';
import { createConsultation, fetchMyVetFarms, type VetFarm } from '@/lib/vet';

type Row = Record<string, unknown>;
type Animal = {
  id: string;
  farm_id: string;
  tag: string;
  name: string | null;
  breed: string | null;
  sex: string | null;
  status: string | null;
  birth_date: string | null;
  weight: number | null;
  group_name: string | null;
  dam: string | null;
  sire: string | null;
  lactation: number | null;
  days_in_milk: number | null;
  today_milk: number | null;
  avg_milk: number | null;
  pregnant: boolean | null;
  expected_calving: string | null;
};
type RecordSet = {
  health: Row[];
  consultations: Row[];
  diagnoses: Row[];
  treatments: Row[];
  vaccinations: Row[];
  procedures: Row[];
  labs: Row[];
  followups: Row[];
  withdrawals: Row[];
  administrations: Row[];
};

const EMPTY_RECORDS: RecordSet = {
  health: [], consultations: [], diagnoses: [], treatments: [], vaccinations: [],
  procedures: [], labs: [], followups: [], withdrawals: [], administrations: [],
};

function textValue(row: Row, key: string): string {
  const value = row[key];
  if (value === null || value === undefined || value === '') return '—';
  return String(value);
}

function dateValue(value: unknown): string {
  if (!value) return '—';
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
}

function RecordList({ title, rows, dateKey, titleKey, detailKeys = [] }: {
  title: string;
  rows: Row[];
  dateKey: string;
  titleKey: string;
  detailKeys?: string[];
}) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">{title} <span className="text-sm font-normal text-muted-foreground">({rows.length})</span></CardTitle>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No records available.</p>
        ) : (
          <div className="space-y-3">
            {rows.map((row) => (
              <div key={String(row.id)} className="border-t border-border/60 pt-3 first:border-0 first:pt-0">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="text-sm font-medium">{textValue(row, titleKey)}</p>
                  <span className="text-xs text-muted-foreground">{dateValue(row[dateKey])}</span>
                </div>
                {detailKeys.map((key) => {
                  const value = textValue(row, key);
                  return value !== '—' ? <p key={key} className="mt-1 text-xs text-muted-foreground">{key.replaceAll('_', ' ')}: {value}</p> : null;
                })}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function VetAnimalRecordPage() {
  const params = useParams<{ animalId: string }>();
  const animalId = params.animalId;
  const router = useRouter();
  const { user } = useAuth();
  const { t } = usePreferences();
  const [animal, setAnimal] = useState<Animal | null>(null);
  const [farm, setFarm] = useState<VetFarm | null>(null);
  const [records, setRecords] = useState<RecordSet>(EMPTY_RECORDS);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState('');
  const [showSchedule, setShowSchedule] = useState(false);
  const [scheduledAt, setScheduledAt] = useState(() => new Date().toISOString().slice(0, 16));
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!user || !animalId) return;
    setLoading(true);
    setFailed('');
    try {
      const relationships = await fetchMyVetFarms(user.id);
      const { data: animalRow, error: animalError } = await supabase
        .from('animals')
        .select('*')
        .eq('id', animalId)
        .maybeSingle();
      if (animalError) throw animalError;
      if (!animalRow) throw new Error('Animal not found or you do not have permission to view it.');
      const authorisedFarm = relationships.find(
        (relationship) => relationship.farm_id === animalRow.farm_id && relationship.status === 'ACCEPTED'
      );
      if (!authorisedFarm) throw new Error('This animal is not part of a farm with an accepted veterinary relationship.');

      const farmId = authorisedFarm.farm_id;
      const [health, consultations, diagnoses, treatments, vaccinations, procedures, labs, followups, withdrawals, administrations] = await Promise.all([
        supabase.from('health_events').select('*').eq('farm_id', farmId).eq('animal_id', animalId).order('date', { ascending: false }).limit(100),
        supabase.from('vet_consultations').select('*').eq('farm_id', farmId).eq('animal_id', animalId).order('scheduled_at', { ascending: false }).limit(100),
        supabase.from('animal_diagnoses').select('*').eq('farm_id', farmId).eq('animal_id', animalId).order('diagnosed_at', { ascending: false }).limit(100),
        supabase.from('animal_treatments').select('*').eq('farm_id', farmId).eq('animal_id', animalId).order('prescribed_at', { ascending: false }).limit(100),
        supabase.from('animal_vaccinations').select('*').eq('farm_id', farmId).eq('animal_id', animalId).order('vaccination_date', { ascending: false }).limit(100),
        supabase.from('animal_procedures').select('*').eq('farm_id', farmId).eq('animal_id', animalId).order('procedure_date', { ascending: false }).limit(100),
        supabase.from('animal_lab_results').select('*').eq('farm_id', farmId).eq('animal_id', animalId).order('requested_at', { ascending: false }).limit(100),
        supabase.from('animal_health_followups').select('*').eq('farm_id', farmId).eq('animal_id', animalId).order('due_date', { ascending: false }).limit(100),
        supabase.from('animal_withdrawal_periods').select('*').eq('farm_id', farmId).eq('animal_id', animalId).order('ends_on', { ascending: false }).limit(100),
        supabase.from('treatment_administrations').select('*').eq('farm_id', farmId).eq('animal_id', animalId).order('administered_at', { ascending: false }).limit(100),
      ]);
      const results = [health, consultations, diagnoses, treatments, vaccinations, procedures, labs, followups, withdrawals, administrations];
      const errorResult = results.find((result) => result.error);
      if (errorResult?.error) throw errorResult.error;

      setAnimal(animalRow as Animal);
      setFarm(authorisedFarm);
      setRecords({
        health: (health.data ?? []) as Row[],
        consultations: (consultations.data ?? []) as Row[],
        diagnoses: (diagnoses.data ?? []) as Row[],
        treatments: (treatments.data ?? []) as Row[],
        vaccinations: (vaccinations.data ?? []) as Row[],
        procedures: (procedures.data ?? []) as Row[],
        labs: (labs.data ?? []) as Row[],
        followups: (followups.data ?? []) as Row[],
        withdrawals: (withdrawals.data ?? []) as Row[],
        administrations: (administrations.data ?? []) as Row[],
      });
    } catch (error) {
      setFailed(error instanceof Error ? error.message : 'Could not load this animal record.');
    } finally {
      setLoading(false);
    }
  }, [user, animalId]);

  useEffect(() => { void load(); }, [load]);

  const scheduleConsultation = async () => {
    if (!animal || !user || !reason.trim() || !scheduledAt) return;
    setSaving(true);
    try {
      await createConsultation({
        farm_id: animal.farm_id,
        veterinarian_user_id: user.id,
        animal_id: animal.id,
        scheduled_at: new Date(scheduledAt).toISOString(),
        reason: reason.trim(),
      });
      toast.success('Consultation scheduled for this animal. You can complete it from your veterinary workspace.');
      setShowSchedule(false);
      setReason('');
      router.push('/app/vet');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not schedule consultation.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;

  if (failed || !animal || !farm) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 p-3 sm:p-4 md:p-6">
        <Button asChild variant="ghost" size="sm"><Link href="/app/vet"><ArrowLeft className="mr-2 h-4 w-4" />Back to veterinary workspace</Link></Button>
        <Card><CardContent className="py-10 text-center">
          <ShieldCheck className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">{failed || 'Animal record unavailable.'}</p>
        </CardContent></Card>
      </div>
    );
  }

  const activeWithdrawals = records.withdrawals.filter((row) => {
    const end = row.ends_on ? new Date(String(row.ends_on) + 'T23:59:59') : null;
    return end && end.getTime() >= Date.now();
  });

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-3 sm:p-4 md:p-6">
      <div className="flex flex-col items-stretch justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <Button asChild variant="ghost" size="sm" className="-ml-2"><Link href="/app/vet"><ArrowLeft className="mr-2 h-4 w-4" />Back to veterinary workspace</Link></Button>
          <h1 className="mt-2 break-words text-xl font-semibold sm:text-2xl">{animal.tag}{animal.name ? ` · ${animal.name}` : ''}</h1>
          <p className="text-sm text-muted-foreground">{farm.farm_name} · Individual clinical record</p>
        </div>
        <Button onClick={() => setShowSchedule((value) => !value)}><CalendarDays className="mr-2 h-4 w-4" />Schedule consultation</Button>
      </div>

      {showSchedule && (
        <Card>
          <CardHeader><CardTitle className="text-base">Schedule a consultation for {animal.tag}</CardTitle></CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2"><Label>Date and time</Label><Input type="datetime-local" value={scheduledAt} onChange={(event) => setScheduledAt(event.target.value)} /></div>
            <div className="space-y-2 sm:col-span-2"><Label>Reason for consultation</Label><Textarea rows={3} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Describe the concern or planned examination" /></div>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button variant="outline" onClick={() => setShowSchedule(false)} disabled={saving}>Cancel</Button>
              <Button onClick={scheduleConsultation} disabled={saving || !reason.trim() || !scheduledAt}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Create consultation</Button>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">Breed / sex</p><p className="mt-1 font-medium">{animal.breed || '—'} / {animal.sex || '—'}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">Status</p><p className="mt-1"><Badge variant="outline">{animal.status || 'Unknown'}</Badge></p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">Lactation / days in milk</p><p className="mt-1 font-medium">{animal.lactation ?? '—'} / {animal.days_in_milk ?? '—'}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">Current milk / average</p><p className="mt-1 font-medium">{animal.today_milk ?? '—'} / {animal.avg_milk ?? '—'}</p></CardContent></Card>
      </div>

      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><PawPrint className="h-4 w-4" />Animal profile</CardTitle></CardHeader>
        <CardContent className="grid gap-3 text-sm sm:grid-cols-3">
          <p><span className="text-muted-foreground">Date of birth:</span> {animal.birth_date || '—'}</p>
          <p><span className="text-muted-foreground">Weight:</span> {animal.weight ?? '—'}</p>
          <p><span className="text-muted-foreground">Group:</span> {animal.group_name || '—'}</p>
          <p><span className="text-muted-foreground">Dam:</span> {animal.dam || '—'}</p>
          <p><span className="text-muted-foreground">Sire:</span> {animal.sire || '—'}</p>
          <p><span className="text-muted-foreground">Pregnant:</span> {animal.pregnant == null ? '—' : animal.pregnant ? 'Yes' : 'No'}</p>
          <p><span className="text-muted-foreground">Expected calving:</span> {animal.expected_calving || '—'}</p>
        </CardContent>
      </Card>

      {activeWithdrawals.length > 0 && (
        <Card className="border-gold-500/40 bg-gold-50/50">
          <CardHeader><CardTitle className="text-base">Active withdrawal periods</CardTitle></CardHeader>
          <CardContent className="grid gap-2 sm:grid-cols-2">
            {activeWithdrawals.map((row) => (
              <div key={String(row.id)} className="rounded-lg border border-gold-500/20 p-3 text-sm">
                <p className="font-medium">{textValue(row, 'withdrawal_type')} withdrawal</p>
                <p className="text-xs text-muted-foreground">{textValue(row, 'starts_on')} to {textValue(row, 'ends_on')}</p>
                <p className="text-xs text-muted-foreground">{textValue(row, 'source_type')} · {textValue(row, 'notes')}</p>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <RecordList title="Health timeline" rows={records.health} dateKey="date" titleKey="event_type" detailKeys={['description', 'vet', 'status', 'withdrawal_end']} />
        <RecordList title="Consultations" rows={records.consultations} dateKey="scheduled_at" titleKey="reason" detailKeys={['status', 'findings', 'completed_at']} />
        <RecordList title="Diagnoses" rows={records.diagnoses} dateKey="diagnosed_at" titleKey="diagnosis" detailKeys={['severity', 'icd_code', 'notes']} />
        <RecordList title="Treatments" rows={records.treatments} dateKey="prescribed_at" titleKey="drug_name" detailKeys={['dosage', 'route', 'frequency', 'duration_days', 'status', 'instructions', 'product_manufacturer', 'product_batch_number', 'withdrawal_days_milk', 'withdrawal_days_meat']} />
        <RecordList title="Treatment administrations" rows={records.administrations} dateKey="administered_at" titleKey="dose_given" detailKeys={['dose_unit', 'product_batch_number', 'notes']} />
        <RecordList title="Vaccinations" rows={records.vaccinations} dateKey="vaccination_date" titleKey="vaccine_name" detailKeys={['batch_number', 'dose', 'next_due_date']} />
        <RecordList title="Procedures" rows={records.procedures} dateKey="procedure_date" titleKey="procedure_type" detailKeys={['outcome', 'notes']} />
        <RecordList title="Laboratory results" rows={records.labs} dateKey="requested_at" titleKey="test_name" detailKeys={['lab_name', 'sample_type', 'result_text', 'result_value', 'result_unit', 'is_abnormal', 'resulted_at']} />
        <RecordList title="Follow-ups" rows={records.followups} dateKey="due_date" titleKey="followup_type" detailKeys={['status', 'instructions', 'completed_at']} />
        <RecordList title="Withdrawal history" rows={records.withdrawals} dateKey="starts_on" titleKey="withdrawal_type" detailKeys={['ends_on', 'source_type', 'notes']} />
      </div>

      <div className="flex"><Button asChild variant="outline" className="min-h-11 w-full sm:w-auto"><Link href="/app/vet"><ClipboardCheck className="mr-2 h-4 w-4" />Return to clinical workspace</Link></Button></div>
    </div>
  );
}
