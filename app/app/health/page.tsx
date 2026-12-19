'use client';

import { useEffect, useState, useCallback } from 'react';
import { Plus, Stethoscope, Loader2, AlertCircle, Droplets, Beef, Pencil, Trash2 } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { VetCareSection, DiseaseSection } from '@/components/vet/farm-vet-health';
import { VetMessagesSection } from '@/components/vet/vet-chat';
import { VetInvoicesSection } from '@/components/vet/vet-invoices';
import { VetContactLauncher } from '@/components/vet/vet-contact-actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { PageHeader } from '@/components/ui/page-header';
import { StatTile } from '@/components/ui/stat-tile';
import { EmptyState } from '@/components/ui/empty-state';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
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
import { createRecord, updateRecord, deleteRecord } from '@/lib/offline/data-access';
import { cn } from '@/lib/utils';
import { validateHealth, logAudit, ValidationIssue } from '@/lib/validation';
import { sendFarmAlert } from '@/lib/alerts';
import { ValidationConfirmDialog } from '@/components/validation-confirm-dialog';
import { toast } from 'sonner';
import { usePreferences } from '@/lib/preferences-context';

type Animal = { id: string; tag: string; name: string };
type WithdrawalRecord = {
  id: string;
  animal_id: string;
  withdrawal_type: 'MILK' | 'MEAT';
  starts_on: string;
  ends_on: string;
  notes: string | null;
  animals: { tag: string; name: string }[] | null;
};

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
  const [withdrawalRecords, setWithdrawalRecords] = useState<WithdrawalRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [addOpen, setAddOpen] = useState(false);
  const [editEvent, setEditEvent] = useState<HealthEvent | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<HealthEvent | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [activeTab, setActiveTab] = useState('records');

  useEffect(() => {
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('tab') === 'invoices') {
      setActiveTab('invoices');
    }
  }, []);

  const fetchAll = useCallback(async () => {
    if (!farm) return;
    setLoading(true);
    const [animalsRes, healthRes, withdrawalsRes] = await Promise.all([
      supabase.from('animals').select('id, tag, name').eq('farm_id', farm.id).order('tag'),
      supabase.from('health_events').select('id, date, event_type, description, vet, status, withdrawal_end, animal_id, animals(tag, name)').eq('farm_id', farm.id).order('date', { ascending: false }).limit(50),
      supabase.from('animal_withdrawal_periods').select('id, animal_id, withdrawal_type, starts_on, ends_on, notes, animals(tag, name)').eq('farm_id', farm.id).order('ends_on', { ascending: true }).limit(200),
    ]);
    setAnimals(animalsRes.data || []);
    setEvents(healthRes.data || []);
    setWithdrawalRecords((withdrawalsRes.data || []) as WithdrawalRecord[]);
    setLoading(false);
  }, [farm]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  if (!farm) {
    return (
      <EmptyState
        icon={Stethoscope}
        title={t('health.title')}
        description={t('health.noFarmBody')}
        bordered={false}
        className="py-20"
      />
    );
  }

  const activeWithdrawalRecords = withdrawalRecords.filter((record) => record.ends_on >= new Date().toISOString().slice(0, 10));
  const activeMilkWithdrawals = activeWithdrawalRecords.filter((record) => record.withdrawal_type === 'MILK');
  const activeMeatWithdrawals = activeWithdrawalRecords.filter((record) => record.withdrawal_type === 'MEAT');
  const activeWithdrawals = events.filter((e) => e.status === 'Active' && e.withdrawal_end);
  const activeTreatments = events.filter((e) => e.status === 'Active');

  return (
    <div className="mx-auto max-w-[90rem] space-y-6">
      <PageHeader
        title={t('health.title')}
        description={t('health.subtitle')}
        actions={
          <Dialog open={addOpen} onOpenChange={setAddOpen}>
            <DialogTrigger asChild>
              <Button>
                <Plus className="h-4 w-4" aria-hidden="true" />
                {t('health.addEvent')}
              </Button>
            </DialogTrigger>
            <AddHealthDialog farmId={farm.id} animals={animals} onAdded={() => { setAddOpen(false); fetchAll(); }} />
          </Dialog>
        }
      />

      <Tabs value={activeTab} onValueChange={setActiveTab}>
      <TabsList className="h-auto w-full justify-start gap-1 overflow-x-auto rounded-xl border border-border/70 bg-muted/50 p-1 sm:w-auto">
        <TabsTrigger value="records">{t('health.tab.records')}</TabsTrigger>
        <TabsTrigger value="vet">{t('health.tab.vet')}</TabsTrigger>
        <TabsTrigger value="invoices">Invoices</TabsTrigger>
        <TabsTrigger value="disease">{t('health.tab.disease')}</TabsTrigger>
        <TabsTrigger value="messages">{t('health.tab.messages')}</TabsTrigger>
      </TabsList>

      <TabsContent value="records" className="mt-5 space-y-5">
      {activeWithdrawalRecords.length > 0 && (
        <div className="grid gap-3 md:grid-cols-2">
          {activeMilkWithdrawals.length > 0 && (
            <Card className="border-danger-500/25 bg-danger-50">
              <CardContent className="p-4">
                <div className="mb-3 flex items-center gap-2">
                  <Droplets className="h-5 w-5 text-danger-600" aria-hidden="true" />
                  <p className="font-semibold text-danger-700">{t('health.milkWithdrawal', 'Milk withdrawal')}</p>
                </div>
                <div className="space-y-2">
                  {activeMilkWithdrawals.map((record) => {
                    const animal = Array.isArray(record.animals) ? record.animals[0] : record.animals;
                    return <div key={record.id} className="flex flex-wrap justify-between gap-2 text-sm">
                      <span className="text-danger-900">{animal ? `${animal.tag} — ${animal.name}` : t('health.unknown')}</span>
                      <span className="font-medium text-danger-700" data-numeric>{t('health.until', { date: record.ends_on })}</span>
                    </div>;
                  })}
                </div>
              </CardContent>
            </Card>
          )}
          {activeMeatWithdrawals.length > 0 && (
            <Card className="border-danger-500/25 bg-danger-50">
              <CardContent className="p-4">
                <div className="mb-3 flex items-center gap-2">
                  <Beef className="h-5 w-5 text-danger-600" aria-hidden="true" />
                  <p className="font-semibold text-danger-700">{t('health.meatWithdrawal', 'Meat withdrawal')}</p>
                </div>
                <div className="space-y-2">
                  {activeMeatWithdrawals.map((record) => {
                    const animal = Array.isArray(record.animals) ? record.animals[0] : record.animals;
                    return <div key={record.id} className="flex flex-wrap justify-between gap-2 text-sm">
                      <span className="text-danger-900">{animal ? `${animal.tag} — ${animal.name}` : t('health.unknown')}</span>
                      <span className="font-medium text-danger-700" data-numeric>{t('health.until', { date: record.ends_on })}</span>
                    </div>;
                  })}
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}


      {activeWithdrawals.length > 0 && (
        <Card className="border-danger-500/25 bg-danger-50">
          <CardContent className="pt-4">
            <div className="mb-3 flex items-center gap-3">
              <Droplets className="h-5 w-5 text-danger-600" aria-hidden="true" />
              <p className="font-semibold text-danger-700">{t('health.doNotSell')}</p>
            </div>
            <div className="space-y-2">
              {activeWithdrawals.map((e) => (
                <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="text-danger-900">{(() => { const a = Array.isArray(e.animals) ? e.animals[0] : e.animals; return a ? `${a.tag} — ${a.name}` : t('health.unknown'); })()} · {e.event_type}</span>
                  <span className="font-medium text-danger-700" data-numeric>{t('health.until', { date: e.withdrawal_end ?? '' })}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label={t('health.statActive')} value={activeTreatments.length} icon={Stethoscope} tone="info" />
        <StatTile label={t('health.statWithdrawals')} value={activeWithdrawals.length} icon={Droplets} tone="danger" />
        <StatTile label={t('health.statTotalEvents')} value={events.length} icon={AlertCircle} tone="neutral" />
        <StatTile label={t('health.statAnimals')} value={animals.length} icon={Beef} tone="primary" />
      </div>

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {loading ? (
            <div className="space-y-2 p-4" aria-busy="true">
              {[...Array(4)].map((_, i) => <div key={i} className="h-14 rounded-lg bg-muted animate-pulse" />)}
            </div>
          ) : events.length === 0 ? (
            <EmptyState
              icon={Stethoscope}
              title={t('health.empty')}
              bordered={false}
              className="py-16"
              action={
                <Button onClick={() => setAddOpen(true)}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  {t('health.addEvent')}
                </Button>
              }
            />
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
                    <th className="text-right px-4 py-2.5 font-medium text-muted-foreground">{t('health.col.actions')}</th>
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
                            <Badge variant="danger" className="w-fit text-xs">{t('health.status.Active')}</Badge>
                          ) : (
                            <Badge variant="neutral" className="w-fit text-xs">{t(`health.status.${e.status}`, e.status)}</Badge>
                          )}
                          {e.withdrawal_end && e.status === 'Active' && (
                            <span className="text-xs text-danger-700" data-numeric>{t('health.until', { date: e.withdrawal_end })}</span>
                          )}
                          {e.status === 'Active' && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 px-2 text-xs"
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
                      <td className="px-4 py-2.5">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 w-8 p-0"
                            onClick={() => { setEditEvent(e); setEditOpen(true); }}
                            aria-label={t('health.edit')}
                          >
                            <Pencil className="h-4 w-4" aria-hidden="true" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 w-8 p-0 text-destructive hover:text-destructive hover:bg-destructive/10"
                            onClick={() => setDeleteTarget(e)}
                            aria-label={t('health.delete')}
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </Button>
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

      {/* Edit dialog */}
      <Dialog open={editOpen} onOpenChange={(open) => { setEditOpen(open); if (!open) setEditEvent(null); }}>
        {editEvent && (
          <EditHealthDialog
            farmId={farm.id}
            animals={animals}
            event={editEvent}
            onDone={() => { setEditOpen(false); setEditEvent(null); fetchAll(); }}
          />
        )}
      </Dialog>

      {/* Delete confirmation */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('health.deleteConfirmTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('health.deleteConfirmBody')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteLoading}>{t('health.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deleteLoading}
              onClick={async () => {
                if (!deleteTarget) return;
                setDeleteLoading(true);
                const { queued, error: delError } = await deleteRecord('health_events', deleteTarget.id, farm.id);
                if (delError) {
                  toast.error(t('health.deleteError'));
                  setDeleteLoading(false);
                  return;
                }
                if (queued) toast.info(t('health.deletedOffline'));
                await logAudit({ farmId: farm.id, tableName: 'health_events', recordId: deleteTarget.id, action: 'DELETE', previousValue: { date: deleteTarget.date, eventType: deleteTarget.event_type, status: deleteTarget.status } });
                setDeleteLoading(false);
                setDeleteTarget(null);
                fetchAll();
              }}
            >
              {deleteLoading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : t('health.confirmDelete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      </TabsContent>

      <TabsContent value="vet" className="mt-4">
        <VetCareSection farmId={farm.id} />
      </TabsContent>

      <TabsContent value="invoices" className="mt-4">
        <VetInvoicesSection farmId={farm.id} />
      </TabsContent>

      <TabsContent value="disease" className="mt-4">
        <DiseaseSection farmId={farm.id} animals={animals} />
      </TabsContent>

      <TabsContent value="messages" className="mt-4 space-y-4">
        <VetMessagesSection role="FARM" />
        <Card>
          <CardContent className="space-y-3 p-4">
            <p className="text-sm font-medium">{t('vet.chat.contactVet')}</p>
            <VetContactLauncher farmId={farm.id} farmName={farm.name} animalId={null} />
          </CardContent>
        </Card>
      </TabsContent>
      </Tabs>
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
            <p className="text-xs text-danger-700">{t('health.withdrawalHint')}</p>
          </div>
        )}
        {error && <p role="alert" className="rounded-lg border border-danger-500/25 bg-danger-50 px-3 py-2 text-sm text-danger-700">{error}</p>}
        <Button type="submit" className="w-full" disabled={loading}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : t('health.saveEvent')}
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

function EditHealthDialog({ farmId, animals, event, onDone }: { farmId: string; animals: Animal[]; event: HealthEvent; onDone: () => void }) {
  const { t } = usePreferences();
  const [animalId, setAnimalId] = useState(event.animal_id || '');
  const [date, setDate] = useState(event.date);
  const [eventType, setEventType] = useState(event.event_type);
  const [description, setDescription] = useState(event.description || '');
  const [vet, setVet] = useState(event.vet || '');
  const [status, setStatus] = useState(event.status);
  const [withdrawalEnd, setWithdrawalEnd] = useState(event.withdrawal_end || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [pendingIssues, setPendingIssues] = useState<ValidationIssue[]>([]);

  const doUpdate = async (reason: string) => {
    const updateData: any = {
      date,
      event_type: eventType,
      description: description.trim(),
      vet: vet.trim(),
      status,
      withdrawal_end: withdrawalEnd || null,
    };
    if (animalId) {
      updateData.animal_id = animalId;
      if (status === 'Active') {
        await updateRecord('animals', animalId, { status: 'Sick' });
      }
    }

    const { queued, error: updateError } = await updateRecord('health_events', event.id, updateData);
    if (updateError) {
      setError(updateError);
      setLoading(false);
      return;
    }
    if (queued) toast.info(t('health.updatedOffline'));
    await logAudit({ farmId, tableName: 'health_events', recordId: event.id, action: 'UPDATE', newValue: { animalId, date, eventType, status, withdrawalEnd }, reason });
    setLoading(false);
    onDone();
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
    await doUpdate('');
  };

  const handleConfirm = async (reason: string) => {
    setPendingIssues([]);
    setLoading(true);
    await doUpdate(reason);
  };

  return (
    <DialogContent className="max-w-lg">
      <DialogHeader>
        <DialogTitle>{t('health.editEvent')}</DialogTitle>
      </DialogHeader>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="edit-animal">{t('health.label.animal')}</Label>
          <Select value={animalId} onValueChange={setAnimalId}>
            <SelectTrigger><SelectValue placeholder={t('health.selectCow')} /></SelectTrigger>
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
            <Label htmlFor="edit-eventType">{t('health.label.eventType')}</Label>
            <Select value={eventType} onValueChange={setEventType}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {eventTypes.map((type) => <SelectItem key={type} value={type}>{t(`health.eventType.${type === 'Routine Check' ? 'RoutineCheck' : type}`, type)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="edit-description">{t('health.label.description')}</Label>
          <Input id="edit-description" value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t('health.descriptionPlaceholder')} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <Label htmlFor="edit-vet">{t('health.label.vet')}</Label>
            <Input id="edit-vet" value={vet} onChange={(e) => setVet(e.target.value)} placeholder="Dr. Kamau" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="edit-status">{t('common.status')}</Label>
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
            <Label htmlFor="edit-withdrawal">{t('health.label.withdrawalEnd')}</Label>
            <Input id="edit-withdrawal" type="date" value={withdrawalEnd} onChange={(e) => setWithdrawalEnd(e.target.value)} />
            <p className="text-xs text-danger-700">{t('health.withdrawalHint')}</p>
          </div>
        )}
        {error && <p role="alert" className="rounded-lg border border-danger-500/25 bg-danger-50 px-3 py-2 text-sm text-danger-700">{error}</p>}
        <Button type="submit" className="w-full" disabled={loading}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : t('health.updateEvent')}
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

