'use client';

import { useEffect, useState, useCallback } from 'react';
import { Plus, Stethoscope, Loader2, AlertCircle, Droplets } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { supabase } from '@/lib/supabase';
import { useFarm } from '@/lib/farm-context';
import { useOffline } from '@/lib/offline/offline-context';
import { createRecord, updateRecord } from '@/lib/offline/data-access';
import { cn } from '@/lib/utils';
import { validateHealth, logAudit, ValidationIssue } from '@/lib/validation';
import { sendFarmAlert } from '@/lib/alerts';
import { ValidationConfirmDialog } from '@/components/validation-confirm-dialog';
import { toast } from 'sonner';
import { usePreferences } from '@/lib/preferences-context';

type Animal = { id: string; tag: string; name: string };
type HealthEvent = {
  id: string;
  date: string;
  event_type: string;
  description: string;
  vet: string;
  status: string;
  withdrawal_end: string | null;
  animal_id: string | null;
  animals: { tag: string; name: string }[] | null;
};

const eventTypes = ['Treatment', 'Vaccination', 'Deworming', 'Routine Check', 'Surgery', 'Other'];
const statusOptions = ['Active', 'Complete', 'Cleared'];

export default function HealthPage() {
  const { t } = usePreferences();
  const { farm } = useFarm();
  const { isOnline } = useOffline();
  const [animals, setAnimals] = useState<Animal[]>([]);
  const [events, setEvents] = useState<HealthEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [addOpen, setAddOpen] = useState(false);

  const fetchAll = useCallback(async () => {
    if (!farm) return;
    setLoading(true);
    const [animalsRes, healthRes] = await Promise.all([
      supabase.from('animals').select('id, tag, name').eq('farm_id', farm.id).order('tag'),
      supabase.from('health_events').select('id, date, event_type, description, vet, status, withdrawal_end, animal_id, animals(tag, name)').eq('farm_id', farm.id).order('date', { ascending: false }).limit(50),
    ]);
    setAnimals(animalsRes.data || []);
    setEvents(healthRes.data || []);
    setLoading(false);
  }, [farm]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  if (!farm) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <Stethoscope className="h-12 w-12 text-muted-foreground mb-4" />
        <p className="text-muted-foreground">{t('health.noFarmBody')}</p>
      </div>
    );
  }

  const activeWithdrawals = events.filter((e) => e.status === 'Active' && e.withdrawal_end);
  const activeTreatments = events.filter((e) => e.status === 'Active');

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">{t('health.title')}</h1>
          <p className="text-sm text-muted-foreground mt-0.5">{t('health.subtitle')}</p>
        </div>
        <Dialog open={addOpen} onOpenChange={setAddOpen}>
          <DialogTrigger asChild>
            <Button><Plus className="h-4 w-4 mr-1.5" />{t('health.addEvent')}</Button>
          </DialogTrigger>
          <AddHealthDialog farmId={farm.id} animals={animals} onAdded={() => { setAddOpen(false); fetchAll(); }} />
        </Dialog>
      </div>

      {activeWithdrawals.length > 0 && (
        <Card className="border-destructive/30 bg-destructive/5">
          <CardContent className="pt-4">
            <div className="flex items-center gap-3 mb-3">
              <Droplets className="h-5 w-5 text-destructive" />
              <p className="font-semibold text-destructive">{t('health.doNotSell')}</p>
            </div>
            <div className="space-y-2">
              {activeWithdrawals.map((e) => (
                <div key={e.id} className="flex items-center justify-between text-sm">
                  <span>{(() => { const a = Array.isArray(e.animals) ? e.animals[0] : e.animals; return a ? `${a.tag} — ${a.name}` : t('health.unknown'); })()} · {e.event_type}</span>
                  <span className="text-destructive font-medium">{t('health.until', { date: e.withdrawal_end ?? '' })}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="p-4">
          <p className="text-xs font-medium text-muted-foreground">{t('health.statActive')}</p>
          <p className="mt-1 font-display text-2xl font-bold">{activeTreatments.length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-muted-foreground">{t('health.statWithdrawals')}</p>
          <p className="mt-1 font-display text-2xl font-bold text-destructive">{activeWithdrawals.length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-muted-foreground">{t('health.statTotalEvents')}</p>
          <p className="mt-1 font-display text-2xl font-bold">{events.length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-muted-foreground">{t('health.statAnimals')}</p>
          <p className="mt-1 font-display text-2xl font-bold">{animals.length}</p>
        </Card>
      </div>

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {loading ? (
            <div className="space-y-2 p-4">
              {[...Array(4)].map((_, i) => <div key={i} className="h-14 rounded-lg bg-muted animate-pulse" />)}
            </div>
          ) : events.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <Stethoscope className="h-12 w-12 text-muted-foreground mb-4" />
              <p className="text-muted-foreground mb-4">{t('health.empty')}</p>
              <Button onClick={() => setAddOpen(true)}><Plus className="h-4 w-4 mr-1.5" />{t('health.addEvent')}</Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/50">
                    <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">{t('common.date')}</th>
                    <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">{t('health.col.cow')}</th>
                    <th className="text-left px-4 py-2.5 font-medium text-muted-foreground hidden sm:table-cell">{t('health.col.event')}</th>
                    <th className="text-left px-4 py-2.5 font-medium text-muted-foreground hidden md:table-cell">{t('health.col.vet')}</th>
                    <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">{t('common.status')}</th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((e) => (
                    <tr key={e.id} className="border-b border-border/50 hover:bg-muted/30">
                      <td className="px-4 py-2.5 text-muted-foreground">{e.date}</td>
                      <td className="px-4 py-2.5">
                        {(() => { const a = Array.isArray(e.animals) ? e.animals[0] : e.animals; return a ? (
                          <span><span className="font-mono font-medium">{a.tag}</span> <span className="text-muted-foreground ml-1">{a.name}</span></span>
                        ) : '—'; })()}
                      </td>
                      <td className="px-4 py-2.5 hidden sm:table-cell">{t(`health.eventType.${e.event_type}`, e.event_type)}</td>
                      <td className="px-4 py-2.5 text-muted-foreground hidden md:table-cell">{e.vet || '—'}</td>
                      <td className="px-4 py-2.5">
                        <div className="flex flex-col gap-1">
                          {e.status === 'Active' ? (
                            <Badge variant="destructive" className="text-xs w-fit">{t('health.status.Active')}</Badge>
                          ) : (
                            <Badge variant="secondary" className="text-xs w-fit">{t(`health.status.${e.status}`, e.status)}</Badge>
                          )}
                          {e.withdrawal_end && e.status === 'Active' && (
                            <span className="text-xs text-destructive">{t('health.until', { date: e.withdrawal_end })}</span>
                          )}
                          {e.status === 'Active' && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-xs h-6 px-2"
                              onClick={async () => {
                                const { queued } = await updateRecord('health_events', e.id, { status: 'Complete' });
                                if (queued) toast.info(t('health.statusUpdatedOffline'));
                                if (e.animal_id) {
                                  const { data: otherActive } = await supabase.from('health_events')
                                    .select('id').eq('animal_id', e.animal_id).eq('status', 'Active').neq('id', e.id).maybeSingle();
                                  if (!otherActive) {
                                    await updateRecord('animals', e.animal_id, { status: 'Lactating' });
                                  }
                                }
                                fetchAll();
                              }}
                            >
                              {t('health.markComplete')}
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function AddHealthDialog({ farmId, animals, onAdded }: { farmId: string; animals: Animal[]; onAdded: () => void }) {
  const { t } = usePreferences();
  const [animalId, setAnimalId] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [eventType, setEventType] = useState('Treatment');
  const [description, setDescription] = useState('');
  const [vet, setVet] = useState('');
  const [status, setStatus] = useState('Active');
  const [withdrawalEnd, setWithdrawalEnd] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [pendingIssues, setPendingIssues] = useState<ValidationIssue[]>([]);

  const doInsert = async (reason: string) => {
    const insertData: any = {
      farm_id: farmId,
      date,
      event_type: eventType,
      description: description.trim(),
      vet: vet.trim(),
      status,
      withdrawal_end: withdrawalEnd || null,
    };
    if (animalId) {
      insertData.animal_id = animalId;
      if (status === 'Active') {
        await updateRecord('animals', animalId, { status: 'Sick' });
      }
    }

    const { id: insertedId, queued, error: insertError } = await createRecord('health_events', insertData);
    if (insertError) {
      setError(insertError);
      setLoading(false);
      return;
    }
    if (queued) toast.info(t('health.savedOffline'));
    await logAudit({ farmId, tableName: 'health_events', recordId: insertedId, action: 'INSERT', newValue: { animalId, date, eventType, status, withdrawalEnd } });
    if (eventType === 'Treatment' && status === 'Active') {
      const cow = animals.find((a) => a.id === animalId);
      sendFarmAlert(farmId, 'health_treatment', 'Health Treatment Recorded', `${cow?.name || cow?.tag || 'An animal'} received a ${eventType.toLowerCase()} on ${date}.${withdrawalEnd ? ` Milk withdrawal until ${withdrawalEnd}.` : ''}`);
    }
    setLoading(false);
    onAdded();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    const result = await validateHealth({ farmId, animalId, date, eventType, status, withdrawalEnd });
    if (!result.canProceed) {
      setError(result.issues.filter((i) => i.level === 'BLOCK').map((i) => i.message).join(' '));
      setLoading(false);
      return;
    }
    if (result.requiresConfirmation) {
      setPendingIssues(result.issues);
      setLoading(false);
      return;
    }
    await doInsert('');
  };

  const handleConfirm = async (reason: string) => {
    setPendingIssues([]);
    setLoading(true);
    await doInsert(reason);
  };

  return (
    <DialogContent className="max-w-lg">
      <DialogHeader>
        <DialogTitle>{t('health.addEvent')}</DialogTitle>
      </DialogHeader>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="animal">{t('health.label.animal')}</Label>
          <Select value={animalId} onValueChange={setAnimalId}>
            <SelectTrigger><SelectValue placeholder={t('health.selectCow')} /></SelectTrigger>
            <SelectContent>
              {animals.map((a) => <SelectItem key={a.id} value={a.id}>{a.tag} — {a.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <Label htmlFor="date">{t('common.date')}</Label>
            <Input id="date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="eventType">{t('health.label.eventType')}</Label>
            <Select value={eventType} onValueChange={setEventType}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {eventTypes.map((type) => <SelectItem key={type} value={type}>{t(`health.eventType.${type === 'Routine Check' ? 'RoutineCheck' : type}`, type)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="description">{t('health.label.description')}</Label>
          <Input id="description" value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t('health.descriptionPlaceholder')} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <Label htmlFor="vet">{t('health.label.vet')}</Label>
            <Input id="vet" value={vet} onChange={(e) => setVet(e.target.value)} placeholder="Dr. Kamau" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="status">{t('common.status')}</Label>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {statusOptions.map((s) => <SelectItem key={s} value={s}>{t(`health.status.${s}`, s)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
        {status === 'Active' && (
          <div className="space-y-2">
            <Label htmlFor="withdrawal">{t('health.label.withdrawalEnd')}</Label>
            <Input id="withdrawal" type="date" value={withdrawalEnd} onChange={(e) => setWithdrawalEnd(e.target.value)} />
            <p className="text-xs text-destructive">{t('health.withdrawalHint')}</p>
          </div>
        )}
        {error && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>}
        <Button type="submit" className="w-full" disabled={loading}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : t('health.saveEvent')}
        </Button>
      </form>
      <ValidationConfirmDialog
        open={pendingIssues.length > 0}
        issues={pendingIssues}
        onConfirm={handleConfirm}
        onCancel={() => setPendingIssues([])}
        loading={loading}
        title={t('health.reviewTitle')}
      />
    </DialogContent>
  );
}
