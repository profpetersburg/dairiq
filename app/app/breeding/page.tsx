'use client';

import { useEffect, useState, useCallback, useMemo } from 'react';
import { Plus, Heart, Loader2, AlertTriangle, CheckCircle2, XCircle, Calendar, Edit3, Trash2, Save, BarChart3, Baby } from 'lucide-react';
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
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogAction,
  AlertDialogCancel,
} from '@/components/ui/alert-dialog';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from 'recharts';
import { supabase } from '@/lib/supabase';
import { useFarm } from '@/lib/farm-context';
import { useOffline } from '@/lib/offline/offline-context';
import { createRecord, updateRecord, deleteRecord } from '@/lib/offline/data-access';
import { cn } from '@/lib/utils';
import { validateBreeding, logAudit, ValidationIssue } from '@/lib/validation';
import { sendFarmAlert } from '@/lib/alerts';
import { ValidationConfirmDialog } from '@/components/validation-confirm-dialog';
import { toast } from 'sonner';
import { usePreferences } from '@/lib/preferences-context';

type Animal = { id: string; tag: string; name: string; pregnant: boolean; expected_calving: string | null };
type BreedingEvent = {
  id: string;
  date: string;
  event_type: string;
  details: string;
  animal_id: string | null;
  animals: { tag: string; name: string }[] | null;
};

const breedingTypes = ['Heat', 'AI', 'Natural Service', 'Pregnancy Check', 'Dry-off', 'Calving'];
const colorMap: Record<string, string> = {
  Heat: 'bg-success/10 text-success border-success/20',
  AI: 'bg-primary/10 text-primary border-primary/20',
  'Natural Service': 'bg-primary/10 text-primary border-primary/20',
  'Pregnancy Check': 'bg-accent/10 text-accent-foreground border-accent/20',
  'Dry-off': 'bg-warning/10 text-warning border-warning/20',
  Calving: 'bg-destructive/10 text-destructive border-destructive/20',
};
const chartColors: Record<string, string> = {
  Heat: '#22c55e',
  AI: '#3b82f6',
  'Natural Service': '#6366f1',
  'Pregnancy Check': '#f59e0b',
  'Dry-off': '#eab308',
  Calving: '#ef4444',
};

function daysUntil(dateStr: string): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(dateStr);
  target.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / 86400000);
}

function monthKey(dateStr: string): string {
  return dateStr.slice(0, 7);
}

function monthLabel(key: string): string {
  const [y, m] = key.split('-');
  const d = new Date(Number(y), Number(m) - 1, 1);
  return d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
}

export default function BreedingPage() {
  const { t } = usePreferences();
  const { farm, isAdmin } = useFarm();
  const { isOnline } = useOffline();
  const [animals, setAnimals] = useState<Animal[]>([]);
  const [events, setEvents] = useState<BreedingEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [addOpen, setAddOpen] = useState(false);
  const [editEvent, setEditEvent] = useState<BreedingEvent | null>(null);
  const [deleteEvent, setDeleteEvent] = useState<BreedingEvent | null>(null);

  const fetchAll = useCallback(async () => {
    if (!farm) return;
    setLoading(true);
    const [animalsRes, breedingRes] = await Promise.all([
      supabase.from('animals').select('id, tag, name, pregnant, expected_calving').eq('farm_id', farm.id).order('tag'),
      supabase.from('breeding_events').select('id, date, event_type, details, animal_id, animals(tag, name)').eq('farm_id', farm.id).order('date', { ascending: false }).limit(50),
    ]);
    setAnimals(animalsRes.data || []);
    setEvents(breedingRes.data || []);
    setLoading(false);
  }, [farm]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  const chartData = useMemo(() => {
    const byMonth: Record<string, Record<string, number>> = {};
    for (const e of events) {
      const key = monthKey(e.date);
      if (!byMonth[key]) byMonth[key] = {};
      byMonth[key][e.event_type] = (byMonth[key][e.event_type] || 0) + 1;
    }
    const sorted = Object.keys(byMonth).sort();
    return sorted.map((key) => ({
      month: monthLabel(key),
      ...breedingTypes.reduce((acc, t) => {
        acc[t] = byMonth[key][t] || 0;
        return acc;
      }, {} as Record<string, number>),
    }));
  }, [events]);

  if (!farm) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <Heart className="h-12 w-12 text-muted-foreground mb-4" />
        <p className="text-muted-foreground">{t('breeding.noFarmBody')}</p>
      </div>
    );
  }

  const pregnantCows = animals.filter((a) => a.pregnant && a.expected_calving);
  const calvingSoon = pregnantCows
    .map((c) => ({ ...c, daysLeft: daysUntil(c.expected_calving!) }))
    .filter((c) => c.daysLeft <= 14)
    .sort((a, b) => a.daysLeft - b.daysLeft);
  const overdue = calvingSoon.filter((c) => c.daysLeft < 0);
  const dueSoon = calvingSoon.filter((c) => c.daysLeft >= 0);

  const handleDelete = async () => {
    if (!deleteEvent || !farm) return;
    const { queued, error } = await deleteRecord('breeding_events', deleteEvent.id, farm.id);
    if (error) { toast.error(error); return; }
    if (queued) toast.info(t('breeding.deleteQueued'));
    await logAudit({ farmId: farm.id, tableName: 'breeding_events', recordId: deleteEvent.id, action: 'DELETE', previousValue: { date: deleteEvent.date, eventType: deleteEvent.event_type } });
    setDeleteEvent(null);
    fetchAll();
  };

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">{t('breeding.title')}</h1>
          <p className="text-sm text-muted-foreground mt-0.5">{t('breeding.subtitle')}</p>
        </div>
        <Dialog open={addOpen} onOpenChange={setAddOpen}>
          <DialogTrigger asChild>
            <Button><Plus className="h-4 w-4 mr-1.5" />{t('breeding.recordEvent')}</Button>
          </DialogTrigger>
          <AddBreedingDialog farmId={farm.id} animals={animals} onAdded={() => { setAddOpen(false); fetchAll(); }} />
        </Dialog>
      </div>

      {/* Calving alerts */}
      {calvingSoon.length > 0 && (
        <div className="space-y-2">
          {overdue.length > 0 && (
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-4">
              <div className="flex items-center gap-2 mb-2">
                <AlertTriangle className="h-5 w-5 text-destructive" />
                <h3 className="font-semibold text-destructive">{t('breeding.overdueTitle')}</h3>
              </div>
              <div className="space-y-1.5">
                {overdue.map((c) => (
                  <div key={c.id} className="flex items-center justify-between rounded-md bg-destructive/5 px-3 py-2">
                    <div>
                      <span className="font-medium">{c.name || t('breeding.unnamed')}</span>
                      <span className="text-sm text-muted-foreground ml-2 font-mono">#{c.tag}</span>
                    </div>
                    <Badge variant="destructive" className="text-xs">
                      {Math.abs(c.daysLeft) === 1 ? t('breeding.overdueOne', { days: Math.abs(c.daysLeft) }) : t('breeding.overdueMany', { days: Math.abs(c.daysLeft) })}
                    </Badge>
                  </div>
                ))}
              </div>
            </div>
          )}
          {dueSoon.length > 0 && (
            <div className="rounded-lg border border-warning/30 bg-warning/10 p-4">
              <div className="flex items-center gap-2 mb-2">
                <Calendar className="h-5 w-5 text-warning" />
                <h3 className="font-semibold text-warning">{t('breeding.dueSoonTitle')}</h3>
              </div>
              <div className="space-y-1.5">
                {dueSoon.map((c) => (
                  <div key={c.id} className="flex items-center justify-between rounded-md bg-warning/5 px-3 py-2">
                    <div>
                      <span className="font-medium">{c.name || t('breeding.unnamed')}</span>
                      <span className="text-sm text-muted-foreground ml-2 font-mono">#{c.tag}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm text-muted-foreground">
                        {new Date(c.expected_calving!).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                      </span>
                      <Badge variant="outline" className="text-xs border-warning/40 text-warning">
                        {c.daysLeft === 0 ? t('common.today') : c.daysLeft === 1 ? t('breeding.tomorrow') : t('breeding.daysCount', { days: c.daysLeft })}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Pregnant cows list */}
      {pregnantCows.length > 0 && (
        <Card>
          <CardContent className="p-4">
            <h3 className="font-display font-semibold mb-3 flex items-center gap-2">
              <Heart className="h-4 w-4 text-accent-foreground" />
              {t('breeding.pregnantCows', { count: pregnantCows.length })}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {pregnantCows
                .sort((a, b) => (a.expected_calving || '').localeCompare(b.expected_calving || ''))
                .map((c) => {
                  const days = daysUntil(c.expected_calving!);
                  return (
                    <div key={c.id} className="flex items-center justify-between rounded-lg border border-border p-3">
                      <div className="min-w-0">
                        <p className="font-medium truncate">{c.name || t('breeding.unnamed')}</p>
                        <p className="text-xs text-muted-foreground font-mono">#{c.tag}</p>
                      </div>
                      <div className="text-right shrink-0 ml-2">
                        <p className="text-xs text-muted-foreground">
                          {new Date(c.expected_calving!).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                        </p>
                        <Badge
                          variant="outline"
                          className={cn(
                            'text-xs mt-0.5',
                            days < 0 ? 'border-destructive/40 text-destructive' : days <= 7 ? 'border-warning/40 text-warning' : 'border-accent/40 text-accent-foreground'
                          )}
                        >
                          {days < 0 ? t('breeding.daysOverdueShort', { days: Math.abs(days) }) : days === 0 ? t('common.today') : t('breeding.daysLeftShort', { days })}
                        </Badge>
                      </div>
                    </div>
                  );
                })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Breeding trend chart */}
      {events.length > 0 && chartData.length > 0 && (
        <Card>
          <CardContent className="p-4">
            <h3 className="font-display font-semibold mb-3 flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-primary" />
              {t('breeding.chartTitle')}
            </h3>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 4, right: 4, bottom: 4, left: -16 }}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-border/50" />
                  <XAxis dataKey="month" tick={{ fontSize: 12 }} className="fill-muted-foreground" />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12 }} className="fill-muted-foreground" />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'hsl(var(--card))',
                      border: '1px solid hsl(var(--border))',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  {breedingTypes.map((t) => (
                    <Bar key={t} dataKey={t} stackId="a" fill={chartColors[t]} radius={[0, 0, 0, 0]} />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="p-4">
          <p className="text-xs font-medium text-muted-foreground">{t('breeding.statTotalEvents')}</p>
          <p className="mt-1 font-display text-2xl font-bold">{events.length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-muted-foreground">{t('breeding.statAi')}</p>
          <p className="mt-1 font-display text-2xl font-bold">{events.filter((e) => e.event_type === 'AI' || e.event_type === 'Natural Service').length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-muted-foreground">{t('breeding.statPregnant')}</p>
          <p className="mt-1 font-display text-2xl font-bold">{pregnantCows.length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-muted-foreground">{t('breeding.statCalvings')}</p>
          <p className="mt-1 font-display text-2xl font-bold">{events.filter((e) => e.event_type === 'Calving').length}</p>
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
              <Heart className="h-12 w-12 text-muted-foreground mb-4" />
              <p className="text-muted-foreground mb-4">{t('breeding.empty')}</p>
              <Button onClick={() => setAddOpen(true)}><Plus className="h-4 w-4 mr-1.5" />{t('breeding.recordEvent')}</Button>
            </div>
          ) : (
            <div className="p-4 space-y-2">
              {events.map((e) => {
                const a = Array.isArray(e.animals) ? e.animals[0] : e.animals;
                return (
                  <div key={e.id} className="flex items-center gap-3 rounded-lg border border-border p-3 hover:bg-muted/30 transition-colors">
                    <div className="text-center w-12 shrink-0">
                      <p className="text-xs text-muted-foreground">{new Date(e.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</p>
                      <p className="font-display text-lg font-bold">{e.date.split('-')[2]}</p>
                    </div>
                    <span className={cn('flex items-center rounded-full border px-3 py-1 text-xs font-medium shrink-0', colorMap[e.event_type] || 'bg-muted text-muted-foreground border-border')}>
                      {t(`breeding.type.${e.event_type === 'Natural Service' ? 'NaturalService' : e.event_type === 'Pregnancy Check' ? 'PregnancyCheck' : e.event_type === 'Dry-off' ? 'Dryoff' : e.event_type}`, e.event_type)}
                    </span>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium">{a ? a.name : t('breeding.unknown')}</p>
                      <p className="text-xs text-muted-foreground font-mono">{a?.tag || '—'}{e.details ? ` · ${e.details}` : ''}</p>
                    </div>
                    {isAdmin && (
                      <div className="flex items-center gap-1 shrink-0" onClick={(e2) => e2.stopPropagation()}>
                        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setEditEvent(e)}>
                          <Edit3 className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive" onClick={() => setDeleteEvent(e)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {editEvent && (
        <EditBreedingDialog
          event={editEvent}
          farmId={farm.id}
          animals={animals}
          onClose={() => setEditEvent(null)}
          onSaved={() => { setEditEvent(null); fetchAll(); }}
        />
      )}

      <AlertDialog open={!!deleteEvent} onOpenChange={(open) => !open && setDeleteEvent(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('breeding.deleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('breeding.deleteBody', {
                type: t(`breeding.type.${deleteEvent?.event_type === 'Natural Service' ? 'NaturalService' : deleteEvent?.event_type === 'Pregnancy Check' ? 'PregnancyCheck' : deleteEvent?.event_type === 'Dry-off' ? 'Dryoff' : deleteEvent?.event_type ?? ''}`, deleteEvent?.event_type ?? ''),
                date: deleteEvent?.date ?? '',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function AddBreedingDialog({ farmId, animals, onAdded }: { farmId: string; animals: Animal[]; onAdded: () => void }) {
  const { t } = usePreferences();
  const [animalId, setAnimalId] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [eventType, setEventType] = useState('Heat');
  const [details, setDetails] = useState('');
  const [pregnancyResult, setPregnancyResult] = useState<'positive' | 'negative' | null>(null);
  const [calfTag, setCalfTag] = useState('');
  const [calfSex, setCalfSex] = useState<'F' | 'M'>('F');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [pendingIssues, setPendingIssues] = useState<ValidationIssue[]>([]);

  const doInsert = async (reason: string) => {
    const insertData: any = {
      farm_id: farmId,
      date,
      event_type: eventType,
      details: details.trim(),
    };
    if (animalId) insertData.animal_id = animalId;

    const { id: insertedId, queued, error: insertError } = await createRecord('breeding_events', insertData);
    if (insertError) {
      setError(insertError);
      setLoading(false);
      return;
    }
    if (queued) toast.info(t('breeding.savedOffline'));
    if (animalId && eventType === 'Pregnancy Check') {
      const isPositive = pregnancyResult === 'positive' || details.toLowerCase().includes('positive');
      if (isPositive) {
        const calvingDate = new Date(date);
        calvingDate.setDate(calvingDate.getDate() + 283);
        await updateRecord('animals', animalId, {
          pregnant: true,
          expected_calving: calvingDate.toISOString().slice(0, 10),
        });
      } else {
        await updateRecord('animals', animalId, {
          pregnant: false,
          expected_calving: null,
        });
      }
    }
    if (animalId && eventType === 'Calving') {
      const dam = animals.find((a) => a.id === animalId);
      const calfTagValue = calfTag.trim() || `CALF-${date.replace(/-/g, '').slice(-4)}-${Math.floor(Math.random() * 900 + 100)}`;
      await createRecord('animals', {
        farm_id: farmId,
        tag: calfTagValue,
        name: '',
        sex: calfSex,
        status: 'Calf',
        birth_date: date,
        dam: dam?.tag || '',
      });
      await updateRecord('animals', animalId, {
        pregnant: false,
        expected_calving: null,
      });
    }
    await logAudit({ farmId, tableName: 'breeding_events', recordId: insertedId, action: 'INSERT', newValue: { animalId, date, eventType, details } });
    if (eventType === 'Pregnancy Check' && (pregnancyResult === 'positive' || details.toLowerCase().includes('positive'))) {
      const cow = animals.find((a) => a.id === animalId);
      sendFarmAlert(farmId, 'pregnancy_confirmed', 'Pregnancy Confirmed', `${cow?.name || cow?.tag || 'A cow'} has been confirmed pregnant on ${date}.`);
    }
    if (eventType === 'Calving') {
      const cow = animals.find((a) => a.id === animalId);
      sendFarmAlert(farmId, 'calving_recorded', 'Calving Recorded', `${cow?.name || cow?.tag || 'A cow'} has calved on ${date}. A new calf has been added to the herd.`);
    }
    setLoading(false);
    onAdded();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    const result = await validateBreeding({ farmId, animalId, date, eventType, details });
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
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{t('breeding.addTitle')}</DialogTitle>
      </DialogHeader>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="animal">{t('breeding.label.animal')}</Label>
          <Select value={animalId} onValueChange={setAnimalId}>
            <SelectTrigger><SelectValue placeholder={t('breeding.selectCow')} /></SelectTrigger>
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
            <Label htmlFor="eventType">{t('breeding.label.eventType')}</Label>
            <Select value={eventType} onValueChange={(v) => { setEventType(v); setPregnancyResult(null); }}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {breedingTypes.map((type) => <SelectItem key={type} value={type}>{t(`breeding.type.${type === 'Natural Service' ? 'NaturalService' : type === 'Pregnancy Check' ? 'PregnancyCheck' : type === 'Dry-off' ? 'Dryoff' : type}`, type)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
        {eventType === 'Pregnancy Check' && (
          <div className="space-y-2">
            <Label>{t('breeding.label.pregnancyResult')}</Label>
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant={pregnancyResult === 'positive' ? 'default' : 'outline'}
                className={cn(
                  'h-auto py-2.5 flex flex-col items-center gap-1',
                  pregnancyResult === 'positive' && 'bg-success text-success-foreground hover:bg-success/90'
                )}
                onClick={() => setPregnancyResult('positive')}
              >
                <CheckCircle2 className="h-5 w-5" />
                <span className="text-sm font-medium">{t('breeding.positive')}</span>
              </Button>
              <Button
                type="button"
                variant={pregnancyResult === 'negative' ? 'default' : 'outline'}
                className={cn(
                  'h-auto py-2.5 flex flex-col items-center gap-1',
                  pregnancyResult === 'negative' && 'bg-destructive text-destructive-foreground hover:bg-destructive/90'
                )}
                onClick={() => setPregnancyResult('negative')}
              >
                <XCircle className="h-5 w-5" />
                <span className="text-sm font-medium">{t('breeding.negative')}</span>
              </Button>
            </div>
          </div>
        )}
        {eventType === 'Calving' && (
          <div className="space-y-2 rounded-lg border border-primary/20 bg-primary/5 p-3">
            <div className="flex items-center gap-2">
              <Baby className="h-4 w-4 text-primary" />
              <Label className="text-sm font-medium">{t('breeding.label.calfDetails')}</Label>
            </div>
            <p className="text-xs text-muted-foreground">{t('breeding.calfHint')}</p>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="calfTag" className="text-xs">{t('breeding.label.calfTag')}</Label>
                <Input id="calfTag" value={calfTag} onChange={(e) => setCalfTag(e.target.value)} placeholder={t('breeding.calfTagPlaceholder')} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="calfSex" className="text-xs">{t('breeding.label.sex')}</Label>
                <Select value={calfSex} onValueChange={(v) => setCalfSex(v as 'F' | 'M')}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="F">{t('breeding.female')}</SelectItem>
                    <SelectItem value="M">{t('breeding.male')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
        )}
        <div className="space-y-2">
          <Label htmlFor="details">{t('breeding.label.details')}</Label>
          <Input id="details" value={details} onChange={(e) => setDetails(e.target.value)} placeholder={t('breeding.detailsPlaceholder')} />
        </div>
        {error && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>}
        <Button type="submit" className="w-full" disabled={loading}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : t('breeding.saveEvent')}
        </Button>
      </form>
      <ValidationConfirmDialog
        open={pendingIssues.length > 0}
        issues={pendingIssues}
        onConfirm={handleConfirm}
        onCancel={() => setPendingIssues([])}
        loading={loading}
        title={t('breeding.reviewTitle')}
      />
    </DialogContent>
  );
}

function EditBreedingDialog({ event, farmId, animals, onClose, onSaved }: {
  event: BreedingEvent;
  farmId: string;
  animals: Animal[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = usePreferences();
  const [animalId, setAnimalId] = useState(event.animal_id || '');
  const [date, setDate] = useState(event.date);
  const [eventType, setEventType] = useState(event.event_type);
  const [details, setDetails] = useState(event.details || '');
  const [pregnancyResult, setPregnancyResult] = useState<'positive' | 'negative' | null>(
    event.event_type === 'Pregnancy Check'
      ? (event.details.toLowerCase().includes('positive') ? 'positive' : event.details.toLowerCase().includes('negative') ? 'negative' : null)
      : null
  );
  const [calfTag, setCalfTag] = useState('');
  const [calfSex, setCalfSex] = useState<'F' | 'M'>('F');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    const updates: any = {
      date,
      event_type: eventType,
      details: details.trim(),
      animal_id: animalId || null,
    };
    const { queued, error: updateError } = await updateRecord('breeding_events', event.id, updates);
    if (updateError) {
      setError(updateError);
      setLoading(false);
      return;
    }
    if (queued) toast.info(t('breeding.updatedOffline'));
    if (animalId && eventType === 'Pregnancy Check') {
      const isPositive = pregnancyResult === 'positive' || details.toLowerCase().includes('positive');
      if (isPositive) {
        const calvingDate = new Date(date);
        calvingDate.setDate(calvingDate.getDate() + 283);
        await updateRecord('animals', animalId, {
          pregnant: true,
          expected_calving: calvingDate.toISOString().slice(0, 10),
        });
      } else {
        await updateRecord('animals', animalId, {
          pregnant: false,
          expected_calving: null,
        });
      }
    }
    if (animalId && eventType === 'Calving' && event.event_type !== 'Calving') {
      const dam = animals.find((a) => a.id === animalId);
      const calfTagValue = calfTag.trim() || `CALF-${date.replace(/-/g, '').slice(-4)}-${Math.floor(Math.random() * 900 + 100)}`;
      await createRecord('animals', {
        farm_id: farmId,
        tag: calfTagValue,
        name: '',
        sex: calfSex,
        status: 'Calf',
        birth_date: date,
        dam: dam?.tag || '',
      });
      await updateRecord('animals', animalId, {
        pregnant: false,
        expected_calving: null,
      });
    }
    await logAudit({ farmId, tableName: 'breeding_events', recordId: event.id, action: 'UPDATE', previousValue: event, newValue: updates });
    setLoading(false);
    onSaved();
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('breeding.editTitle')}</DialogTitle>
          <DialogDescription>{t('breeding.editDesc', { type: t(`breeding.type.${event.event_type === 'Natural Service' ? 'NaturalService' : event.event_type === 'Pregnancy Check' ? 'PregnancyCheck' : event.event_type === 'Dry-off' ? 'Dryoff' : event.event_type}`, event.event_type) })}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSave} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="edit-animal">{t('breeding.label.animal')}</Label>
            <Select value={animalId} onValueChange={setAnimalId}>
              <SelectTrigger><SelectValue placeholder={t('breeding.selectCow')} /></SelectTrigger>
              <SelectContent>
                {animals.map((a) => <SelectItem key={a.id} value={a.id}>{a.tag} — {a.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="edit-date">{t('common.date')}</Label>
              <Input id="edit-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-eventType">{t('breeding.label.eventType')}</Label>
              <Select value={eventType} onValueChange={(v) => { setEventType(v); setPregnancyResult(null); }}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {breedingTypes.map((type) => <SelectItem key={type} value={type}>{t(`breeding.type.${type === 'Natural Service' ? 'NaturalService' : type === 'Pregnancy Check' ? 'PregnancyCheck' : type === 'Dry-off' ? 'Dryoff' : type}`, type)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          {eventType === 'Pregnancy Check' && (
            <div className="space-y-2">
              <Label>{t('breeding.label.pregnancyResult')}</Label>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  variant={pregnancyResult === 'positive' ? 'default' : 'outline'}
                  className={cn(
                    'h-auto py-2.5 flex flex-col items-center gap-1',
                    pregnancyResult === 'positive' && 'bg-success text-success-foreground hover:bg-success/90'
                  )}
                  onClick={() => setPregnancyResult('positive')}
                >
                  <CheckCircle2 className="h-5 w-5" />
                  <span className="text-sm font-medium">{t('breeding.positive')}</span>
                </Button>
                <Button
                  type="button"
                  variant={pregnancyResult === 'negative' ? 'default' : 'outline'}
                  className={cn(
                    'h-auto py-2.5 flex flex-col items-center gap-1',
                    pregnancyResult === 'negative' && 'bg-destructive text-destructive-foreground hover:bg-destructive/90'
                  )}
                  onClick={() => setPregnancyResult('negative')}
                >
                  <XCircle className="h-5 w-5" />
                  <span className="text-sm font-medium">{t('breeding.negative')}</span>
                </Button>
              </div>
            </div>
          )}
          {eventType === 'Calving' && event.event_type !== 'Calving' && (
            <div className="space-y-2 rounded-lg border border-primary/20 bg-primary/5 p-3">
              <div className="flex items-center gap-2">
                <Baby className="h-4 w-4 text-primary" />
                <Label className="text-sm font-medium">{t('breeding.label.calfDetails')}</Label>
              </div>
              <p className="text-xs text-muted-foreground">{t('breeding.calfHint')}</p>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="edit-calfTag" className="text-xs">{t('breeding.label.calfTag')}</Label>
                  <Input id="edit-calfTag" value={calfTag} onChange={(e) => setCalfTag(e.target.value)} placeholder={t('breeding.calfTagPlaceholder')} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-calfSex" className="text-xs">{t('breeding.label.sex')}</Label>
                  <Select value={calfSex} onValueChange={(v) => setCalfSex(v as 'F' | 'M')}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="F">{t('breeding.female')}</SelectItem>
                      <SelectItem value="M">{t('breeding.male')}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="edit-details">{t('breeding.label.details')}</Label>
            <Input id="edit-details" value={details} onChange={(e) => setDetails(e.target.value)} placeholder={t('breeding.detailsPlaceholder')} />
          </div>
          {error && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>}
          <div className="flex gap-2 justify-end">
            <Button type="button" variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
            <Button type="submit" disabled={loading}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4 mr-1.5" />}
              {t('breeding.saveChanges')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
