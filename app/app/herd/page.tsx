'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { Plus, Search, Loader2, Beef, Edit3, Trash2, Save, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/empty-state';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
  DialogDescription,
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
import { supabase } from '@/lib/supabase';
import { useFarm } from '@/lib/farm-context';
import { useOffline } from '@/lib/offline/offline-context';
import { fetchRecords, createRecord, updateRecord, deleteRecord } from '@/lib/offline/data-access';
import { toast } from 'sonner';
import { validateAnimal, logAudit, logOverride, ValidationIssue } from '@/lib/validation';
import { ValidationConfirmDialog } from '@/components/validation-confirm-dialog';
import { VetContactLauncher } from '@/components/vet/vet-contact-actions';
import { usePreferences } from '@/lib/preferences-context';

type Animal = {
  id: string;
  tag: string;
  name: string;
  breed: string;
  sex: string;
  status: string;
  birth_date: string | null;
  weight: number;
  group_name: string;
  dam: string;
  sire: string;
  rfid: string | null;
  lactation: number;
  days_in_milk: number;
  today_milk: number;
  avg_milk: number;
  pregnant: boolean;
  expected_calving: string | null;
};

const statusOptions = ['Lactating', 'Dry', 'Heifer', 'Calf', 'Pregnant', 'Sick', 'Sold', 'Deceased'];
const breedOptions = ['Holstein Friesian', 'Jersey', 'Ayrshire', 'Guernsey', 'Friesian', 'Crossbreed', 'Other'];

export default function HerdPage() {
  const { t } = usePreferences();
  const { farm, isAdmin } = useFarm();
  const { isOnline } = useOffline();
  const [animals, setAnimals] = useState<Animal[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Animal | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [editAnimal, setEditAnimal] = useState<Animal | null>(null);
  const [deleteAnimal, setDeleteAnimal] = useState<Animal | null>(null);
  const [subscriptionUsage, setSubscriptionUsage] = useState<any>(null);

  const fetchAnimals = useCallback(async () => {
    if (!farm) return;
    setLoading(true);
    const { data, fromCache } = await fetchRecords<Animal>('animals', farm.id, { orderBy: 'tag', ascending: true });
    setAnimals(data || []);
    setLoading(false);
    if (fromCache) {
      toast.info(t('herd.offlineData'));
    }
  }, [farm]);

  useEffect(() => {
    fetchAnimals();
  }, [fetchAnimals]);

  useEffect(() => {
    let cancelled = false;
    const loadUsage = async () => {
      if (!farm?.id) { setSubscriptionUsage(null); return; }
      const { data, error } = await supabase.rpc('get_farm_subscription_usage', { p_farm_id: farm.id });
      if (!cancelled) setSubscriptionUsage(error ? null : data);
    };
    loadUsage();
    return () => { cancelled = true; };
  }, [farm?.id]);

  const filtered = animals.filter((a) => {
    const q = search.toLowerCase();
    return !q || a.tag.toLowerCase().includes(q) || a.name.toLowerCase().includes(q) || a.breed.toLowerCase().includes(q) || a.status.toLowerCase().includes(q);
  });

  const handleDelete = async () => {
    if (!deleteAnimal || !farm) return;
    const { queued, error } = await deleteRecord('animals', deleteAnimal.id, farm.id);
    if (error) {
      toast.error(error);
      setDeleteAnimal(null);
      return;
    }
    if (queued) toast.info(t('herd.deleteQueued'));
    await logAudit({ farmId: farm.id, tableName: 'animals', recordId: deleteAnimal.id, action: 'DELETE', previousValue: { tag: deleteAnimal.tag, name: deleteAnimal.name } });
    setAnimals((prev) => prev.filter((a) => a.id !== deleteAnimal.id));
    setDeleteAnimal(null);
    setSelected(null);
  };

  if (!farm) return <NoFarm />;

  return (
    <div className="mx-auto max-w-[90rem] space-y-6">
      <PageHeader
        title={t('herd.title')}
        description={t('herd.summary', {
          animals: animals.length,
          lactating: animals.filter((a) => a.status === 'Lactating').length,
        })}
        actions={
          <Dialog open={addOpen} onOpenChange={setAddOpen}>
            <DialogTrigger asChild>
              <Button>
                <Plus className="h-4 w-4" aria-hidden="true" />
                {t('herd.addAnimal')}
              </Button>
            </DialogTrigger>
            <AddAnimalDialog farmId={farm.id} nextPlanId={subscriptionUsage?.next_plan_id || null} onAdded={() => { setAddOpen(false); fetchAnimals(); }} />
          </Dialog>
        }
      />

      {subscriptionUsage && subscriptionUsage.max_animals !== null && subscriptionUsage.max_animals !== undefined && Number(subscriptionUsage.max_animals) !== -1 && Number.isFinite(Number(subscriptionUsage.max_animals)) && (
        <div className={`rounded-xl border p-4 ${Number(subscriptionUsage.active_animals) >= Number(subscriptionUsage.max_animals) ? 'border-destructive/30 bg-destructive/5' : Number(subscriptionUsage.active_animals) / Math.max(1, Number(subscriptionUsage.max_animals)) >= 0.8 ? 'border-warning/30 bg-warning/5' : 'border-border bg-card'}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">Herd plan usage</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {Number(subscriptionUsage.active_animals).toLocaleString()} of {Number(subscriptionUsage.max_animals).toLocaleString()} animals used on the {subscriptionUsage.plan_name} plan.
              </p>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
                <div className={`h-full rounded-full ${Number(subscriptionUsage.active_animals) >= Number(subscriptionUsage.max_animals) ? 'bg-destructive' : 'bg-primary'}`} style={{ width: `${Math.min(100, Number(subscriptionUsage.active_animals) / Math.max(1, Number(subscriptionUsage.max_animals)) * 100)}%` }} />
              </div>
              {Number(subscriptionUsage.active_animals) >= Number(subscriptionUsage.max_animals) ? (
                <p className="mt-2 text-xs text-destructive">You have reached your herd allowance. Your existing animal records remain available; upgrade or reduce the active herd before adding more animals.</p>
              ) : Number(subscriptionUsage.active_animals) / Math.max(1, Number(subscriptionUsage.max_animals)) >= 0.8 ? (
                <p className="mt-2 text-xs text-muted-foreground">Your farm is growing. Consider moving to {subscriptionUsage.next_plan_name || 'the next plan'} before you reach the limit.</p>
              ) : null}
            </div>
            {subscriptionUsage.next_plan_id && Number(subscriptionUsage.active_animals) / Math.max(1, Number(subscriptionUsage.max_animals)) >= 0.8 && (
              <Button asChild size="sm" variant="outline"><Link href={`/app/settings?plan=${subscriptionUsage.next_plan_id}`}>View upgrade options</Link></Button>
            )}
          </div>
        </div>
      )}

      <div className="relative w-full max-w-xl">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          placeholder={t('herd.searchPlaceholder')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-10"
          aria-label={t('herd.searchPlaceholder')}
        />
      </div>

      {loading ? (
        <div className="space-y-2" aria-busy="true">
          {[...Array(5)].map((_, i) => <div key={i} className="h-14 rounded-lg bg-muted animate-pulse" />)}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Beef}
          title={t('herd.empty')}
          action={
            animals.length === 0 ? (
              <Button onClick={() => setAddOpen(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                {t('herd.addAnimal')}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="space-y-3 sm:hidden">
            {filtered.map((a) => (
              <Card key={a.id} className="rounded-2xl border-border/80 p-4 shadow-[0_1px_3px_rgba(15,61,46,0.035)]">
                <button
                  type="button"
                  onClick={() => setSelected(a)}
                  className="w-full min-w-0 text-left"
                  aria-label={`View ${a.name || a.tag}`}
                >
                  <div className="flex min-w-0 items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-foreground">{a.name || '—'}</p>
                      <p className="mt-0.5 font-mono text-xs text-muted-foreground">{a.tag}</p>
                    </div>
                    <StatusBadge status={a.status} />
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
                    <div className="min-w-0">
                      <p className="text-xs text-muted-foreground">{t('herd.col.breed')}</p>
                      <p className="truncate font-medium">{a.breed || '—'}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">{t('herd.col.milk')}</p>
                      <p className="font-medium tabular" data-numeric>{Number(a.today_milk) > 0 ? `${Number(a.today_milk).toFixed(1)} L` : '—'}</p>
                    </div>
                    <div className="col-span-2 min-w-0">
                      <p className="text-xs text-muted-foreground">{t('herd.col.group')}</p>
                      <p className="truncate font-medium">{a.group_name || '—'}</p>
                    </div>
                  </div>
                </button>
                {isAdmin && (
                  <div className="mt-3 flex gap-2 border-t border-border/60 pt-3">
                    <Button variant="outline" size="sm" className="min-h-10 flex-1" onClick={() => setEditAnimal(a)}>
                      <Edit3 className="mr-1.5 h-4 w-4" aria-hidden="true" />{t('herd.editDetails')}
                    </Button>
                    <Button variant="ghost" size="sm" className="min-h-10 text-danger-600 hover:text-danger-700" onClick={() => setDeleteAnimal(a)} aria-label={t('common.delete')}>
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                )}
              </Card>
            ))}
          </div>
          <Card className="hidden overflow-hidden rounded-2xl border-border/80 shadow-[0_1px_3px_rgba(15,61,46,0.035)] sm:block">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[42rem] text-sm">
              <thead>
                <tr className="border-b border-border/70 bg-muted/40">
                  <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">{t('herd.col.tag')}</th>
                  <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">{t('herd.col.name')}</th>
                  <th className="text-left px-4 py-2.5 font-medium text-muted-foreground hidden sm:table-cell">{t('herd.col.breed')}</th>
                  <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">{t('herd.col.status')}</th>
                  <th className="text-right px-4 py-2.5 font-medium text-muted-foreground hidden sm:table-cell">{t('herd.col.milk')}</th>
                  <th className="text-left px-4 py-2.5 font-medium text-muted-foreground hidden md:table-cell">{t('herd.col.group')}</th>
                  {isAdmin && <th className="text-right px-4 py-2.5 font-medium text-muted-foreground">{t('herd.col.actions')}</th>}
                </tr>
              </thead>
              <tbody>
                {filtered.map((a) => (
                  <tr
                    key={a.id}
                    onClick={() => setSelected(a)}
                    className="cursor-pointer border-b border-border/50 transition-colors hover:bg-brand-50/60"
                  >
                    <td className="px-4 py-2.5 font-mono font-medium">{a.tag}</td>
                    <td className="px-4 py-2.5">{a.name || '—'}</td>
                    <td className="px-4 py-2.5 text-muted-foreground hidden sm:table-cell">{a.breed || '—'}</td>
                    <td className="px-4 py-2.5"><StatusBadge status={a.status} /></td>
                    <td className="px-4 py-2.5 text-right hidden sm:table-cell" data-numeric>{Number(a.today_milk) > 0 ? `${Number(a.today_milk).toFixed(1)}` : '—'}</td>
                    <td className="px-4 py-2.5 text-muted-foreground hidden md:table-cell">{a.group_name || '—'}</td>
                    {isAdmin && (
                      <td className="px-4 py-2.5 text-right">
                        <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                          <Button variant="ghost" size="icon-sm" onClick={() => setEditAnimal(a)} aria-label={t('herd.editDetails')}>
                            <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                          <Button variant="ghost" size="icon-sm" className="text-danger-600 hover:text-danger-700" onClick={() => setDeleteAnimal(a)} aria-label={t('common.delete')}>
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </Card>
        </>
      )}

      {selected && (
        <AnimalDetailDialog
          animal={selected}
          farmId={farm.id}
          onClose={() => setSelected(null)}
          nextPlanId={subscriptionUsage?.next_plan_id || null}
          canEdit={!!isAdmin}
          onStatusChange={(id, status) => {
            setAnimals((prev) => prev.map((a) => a.id === id ? { ...a, status } : a));
            setSelected((prev) => prev ? { ...prev, status } : null);
          }}
          onEdit={() => { setEditAnimal(selected); setSelected(null); }}
          onDelete={() => { setDeleteAnimal(selected); setSelected(null); }}
        />
      )}

      {editAnimal && (
        <EditAnimalDialog
          animal={editAnimal}
          farmId={farm.id}
          nextPlanId={subscriptionUsage?.next_plan_id || null}
          onClose={() => setEditAnimal(null)}
          onSaved={(updated) => {
            setAnimals((prev) => prev.map((a) => a.id === updated.id ? { ...a, ...updated } : a));
            setEditAnimal(null);
          }}
        />
      )}

      <AlertDialog open={!!deleteAnimal} onOpenChange={(open) => !open && setDeleteAnimal(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('herd.deleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('herd.deleteBody', {
                name: deleteAnimal?.name || t('herd.unnamed'),
                tag: deleteAnimal?.tag ?? '',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-danger-600 text-white hover:bg-danger-700">
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function AddAnimalDialog({ farmId, nextPlanId, onAdded }: { farmId: string; nextPlanId: string | null; onAdded: () => void }) {
  const { t } = usePreferences();
  const [tag, setTag] = useState('');
  const [name, setName] = useState('');
  const [breed, setBreed] = useState('Holstein Friesian');
  const [sex, setSex] = useState('F');
  const [status, setStatus] = useState('Lactating');
  const [birthDate, setBirthDate] = useState('');
  const [weight, setWeight] = useState('');
  const [group, setGroup] = useState('');
  const [dam, setDam] = useState('');
  const [sire, setSire] = useState('');
  const [rfid, setRfid] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [limitReached, setLimitReached] = useState(false);
  const [pendingIssues, setPendingIssues] = useState<ValidationIssue[]>([]);

  const doInsert = async (reason: string) => {
    const payload = {
      farm_id: farmId,
      tag: tag.trim(),
      name: name.trim(),
      breed,
      sex,
      status,
      birth_date: birthDate || null,
      weight: weight ? parseFloat(weight) : 0,
      group_name: group.trim(),
      dam: dam.trim(),
      sire: sire.trim(),
      rfid: rfid.trim() || null,
    };
    const { id, data: inserted, queued, error: createErr } = await createRecord('animals', payload);
    if (createErr) {
      setLimitReached(createErr.toLowerCase().includes('herd limit reached') || createErr.toLowerCase().includes('animal limit reached'));
      setError(createErr);
      setLoading(false);
      return;
    }
    if (queued) toast.info(t('herd.savedOffline'));
    await logAudit({ farmId, tableName: 'animals', recordId: id, action: 'INSERT', newValue: { tag, name, breed, sex, status, birthDate, weight, rfid } });
    if (reason) {
      await logOverride({ farmId, tableName: 'animals', recordId: id, validationType: 'CONFIRM', ruleName: 'override', reason });
    }
    setLoading(false);
    onAdded();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const missing: string[] = [];
    if (!tag.trim()) missing.push(t('herd.field.tag'));
    if (!name.trim()) missing.push(t('herd.field.name'));
    if (!breed.trim()) missing.push(t('herd.field.breed'));
    if (!sex) missing.push(t('herd.field.sex'));
    if (!status) missing.push(t('herd.field.status'));
    if (!birthDate) missing.push(t('herd.field.birthDate'));
    if (!weight) missing.push(t('herd.field.weight'));
    if (!group.trim()) missing.push(t('herd.field.group'));
    if (!dam.trim()) missing.push(t('herd.field.dam'));
    if (!sire.trim()) missing.push(t('herd.field.sire'));
    if (missing.length > 0) {
      setError(t('herd.fillRequired', { fields: missing.join(', ') }));
      return;
    }
    setLoading(true);
    setError('');
    setLimitReached(false);
    const result = await validateAnimal({ farmId, tag, name, breed, sex, status, birthDate, weight, rfid, group, dam, sire });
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
    <DialogContent className="max-w-lg max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-h-[90vh]">
      <DialogHeader>
        <DialogTitle>{t('herd.addAnimal')}</DialogTitle>
      </DialogHeader>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="tag">{t('herd.label.tagNumber')}</Label>
            <Input id="tag" value={tag} onChange={(e) => setTag(e.target.value)} placeholder="A104" required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="name">{t('herd.label.name')}</Label>
            <Input id="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Bella" required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="breed">{t('herd.label.breed')}</Label>
            <Select value={breed} onValueChange={setBreed}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {breedOptions.map((b) => <SelectItem key={b} value={b}>{b}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="sex">{t('herd.label.sex')}</Label>
            <Select value={sex} onValueChange={setSex}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="F">{t('herd.female')}</SelectItem>
                <SelectItem value="M">{t('herd.male')}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="status">{t('herd.label.status')}</Label>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {statusOptions.map((s) => <SelectItem key={s} value={s}>{t(`herd.status.${s}`, s)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="weight">{t('herd.label.weight')}</Label>
            <Input id="weight" type="number" value={weight} onChange={(e) => setWeight(e.target.value)} placeholder="580" required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="birthDate">{t('herd.label.birthDate')}</Label>
            <Input id="birthDate" type="date" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="group">{t('herd.label.group')}</Label>
            <Input id="group" value={group} onChange={(e) => setGroup(e.target.value)} placeholder="Milking Herd" required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="dam">{t('herd.label.dam')}</Label>
            <Input id="dam" value={dam} onChange={(e) => setDam(e.target.value)} placeholder="A089" required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="sire">{t('herd.label.sire')}</Label>
            <Input id="sire" value={sire} onChange={(e) => setSire(e.target.value)} placeholder="HF-2201" required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="rfid">{t('herd.label.rfid')}</Label>
            <Input id="rfid" value={rfid} onChange={(e) => setRfid(e.target.value)} placeholder="985-121-0034" />
          </div>
        </div>
        {error && <div role="alert" className="rounded-lg border border-danger-500/25 bg-danger-50 px-3 py-2 text-sm text-danger-700">{error}{limitReached && <div className="mt-2"><Link className="font-semibold underline" href={nextPlanId ? `/app/settings?plan=${nextPlanId}` : '/app/settings'}>Compare plans and upgrade</Link></div>}</div>}
        <div className="flex gap-2 justify-end">
          <Button type="submit" disabled={loading}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : t('herd.addAnimal')}
          </Button>
        </div>
      </form>
      <ValidationConfirmDialog
        open={pendingIssues.length > 0}
        issues={pendingIssues}
        onConfirm={handleConfirm}
        onCancel={() => setPendingIssues([])}
        loading={loading}
        title={t('herd.reviewTitle')}
      />
    </DialogContent>
  );
}

function EditAnimalDialog({ animal, farmId, nextPlanId, onClose, onSaved }: { animal: Animal; farmId: string; nextPlanId: string | null; onClose: () => void; onSaved: (updated: Partial<Animal>) => void }) {
  const { t } = usePreferences();
  const [tag, setTag] = useState(animal.tag);
  const [name, setName] = useState(animal.name);
  const [breed, setBreed] = useState(animal.breed);
  const [sex, setSex] = useState(animal.sex);
  const [status, setStatus] = useState(animal.status);
  const [birthDate, setBirthDate] = useState(animal.birth_date || '');
  const [weight, setWeight] = useState(String(animal.weight || ''));
  const [group, setGroup] = useState(animal.group_name || '');
  const [dam, setDam] = useState(animal.dam || '');
  const [sire, setSire] = useState(animal.sire || '');
  const [rfid, setRfid] = useState(animal.rfid || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [limitReached, setLimitReached] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setLimitReached(false);
    const updates = {
      tag: tag.trim(),
      name: name.trim(),
      breed,
      sex,
      status,
      birth_date: birthDate || null,
      weight: weight ? parseFloat(weight) : 0,
      group_name: group.trim(),
      dam: dam.trim(),
      sire: sire.trim(),
      rfid: rfid.trim() || null,
    };
    const { data, queued, error: updateErr } = await updateRecord('animals', animal.id, updates);
    if (updateErr) {
      setLimitReached(updateErr.toLowerCase().includes('herd limit reached') || updateErr.toLowerCase().includes('animal limit reached'));
      setError(updateErr);
      setLoading(false);
      return;
    }
    if (queued) toast.info(t('herd.changesSavedOffline'));
    await logAudit({ farmId, tableName: 'animals', recordId: animal.id, action: 'UPDATE', previousValue: animal, newValue: updates });
    setLoading(false);
    onSaved(data || updates);
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-lg max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-h-[90vh]">
        <DialogHeader>
          <DialogTitle>{t('herd.editTitle')}</DialogTitle>
          <DialogDescription>{t('herd.editDesc', { name: animal.name || t('herd.unnamed'), tag: animal.tag })}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="edit-tag">{t('herd.label.tagNumber')}</Label>
              <Input id="edit-tag" value={tag} onChange={(e) => setTag(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-name">{t('herd.label.name')}</Label>
              <Input id="edit-name" value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-breed">{t('herd.label.breed')}</Label>
              <Select value={breed} onValueChange={setBreed}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {breedOptions.map((b) => <SelectItem key={b} value={b}>{b}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-sex">{t('herd.label.sex')}</Label>
              <Select value={sex} onValueChange={setSex}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="F">{t('herd.female')}</SelectItem>
                  <SelectItem value="M">{t('herd.male')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-status">{t('herd.label.status')}</Label>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {statusOptions.map((s) => <SelectItem key={s} value={s}>{t(`herd.status.${s}`, s)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-weight">{t('herd.label.weight')}</Label>
              <Input id="edit-weight" type="number" value={weight} onChange={(e) => setWeight(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-birthDate">{t('herd.label.birthDate')}</Label>
              <Input id="edit-birthDate" type="date" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-group">{t('herd.label.group')}</Label>
              <Input id="edit-group" value={group} onChange={(e) => setGroup(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-dam">{t('herd.label.dam')}</Label>
              <Input id="edit-dam" value={dam} onChange={(e) => setDam(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-sire">{t('herd.label.sire')}</Label>
              <Input id="edit-sire" value={sire} onChange={(e) => setSire(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-rfid">{t('herd.label.rfid')}</Label>
              <Input id="edit-rfid" value={rfid} onChange={(e) => setRfid(e.target.value)} />
            </div>
          </div>
          {error && <div role="alert" className="rounded-lg border border-danger-500/25 bg-danger-50 px-3 py-2 text-sm text-danger-700">{error}{limitReached && <div className="mt-2"><Link className="font-semibold underline" href={nextPlanId ? `/app/settings?plan=${nextPlanId}` : '/app/settings'}>Compare plans and upgrade</Link></div>}</div>}
          <div className="flex gap-2 justify-end">
            <Button type="button" variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
            <Button type="submit" disabled={loading}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Save className="h-4 w-4" aria-hidden="true" />}
              {t('herd.saveChanges')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AnimalDetailDialog({ animal, farmId, nextPlanId, onClose, onStatusChange, canEdit, onEdit, onDelete }: {
  animal: Animal;
  farmId: string;
  nextPlanId: string | null;
  onClose: () => void;
  onStatusChange: (id: string, status: string) => void;
  canEdit: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { t } = usePreferences();
  const [editStatus, setEditStatus] = useState(false);
  const [newStatus, setNewStatus] = useState(animal.status);
  const [saving, setSaving] = useState(false);
  const [statusError, setStatusError] = useState('');

  const handleSave = async () => {
    if (newStatus === animal.status) { setEditStatus(false); return; }
    setSaving(true);
    setStatusError('');
    const { queued, error } = await updateRecord('animals', animal.id, { status: newStatus });
    if (error) { setStatusError(error); setSaving(false); return; }
    if (queued) toast.info(t('herd.statusSavedOffline'));
    setSaving(false);
    setEditStatus(false);
    onStatusChange(animal.id, newStatus);
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-lg max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-h-[90vh]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3">
            {animal.name || t('herd.unnamed')}
            <span className="font-mono text-sm text-muted-foreground">#{animal.tag}</span>
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="flex items-center gap-2 flex-wrap">
            {editStatus ? (
              <div className="flex items-center gap-2 w-full">
                <Select value={newStatus} onValueChange={setNewStatus}>
                  <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {statusOptions.map((s) => <SelectItem key={s} value={s}>{t(`herd.status.${s}`, s)}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Button size="sm" onClick={handleSave} disabled={saving}>
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Save className="h-3.5 w-3.5" aria-hidden="true" />}
                  {t('common.save')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => { setEditStatus(false); setNewStatus(animal.status); }} aria-label={t('common.cancel')}>
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </div>
            ) : (
              <>
                <StatusBadge status={animal.status} />
                {canEdit && (
                  <Button size="sm" variant="ghost" onClick={() => setEditStatus(true)}>
                    <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />{t('herd.updateStatus')}
                  </Button>
                )}
              </>
            )}
            {statusError && <div role="alert" className="w-full rounded-lg border border-danger-500/25 bg-danger-50 px-3 py-2 text-sm text-danger-700">{statusError}<div className="mt-2"><Link className="font-semibold underline" href={nextPlanId ? `/app/settings?plan=${nextPlanId}` : '/app/settings'}>Compare plans and upgrade</Link></div></div>}
            <Badge variant="outline">{animal.breed}</Badge>
            <Badge variant="outline">{animal.sex === 'F' ? t('herd.female') : t('herd.male')}</Badge>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <InfoBox label={t('herd.info.lactation')} value={animal.lactation ? `#${animal.lactation}` : '—'} />
            <InfoBox label={t('herd.info.daysInMilk')} value={animal.days_in_milk ? String(animal.days_in_milk) : '—'} />
            <InfoBox label={t('herd.info.todaysMilk')} value={Number(animal.today_milk) > 0 ? `${Number(animal.today_milk).toFixed(1)}L` : '—'} />
            <InfoBox label={t('herd.info.avgMilk')} value={Number(animal.avg_milk) > 0 ? `${Number(animal.avg_milk).toFixed(1)}L` : '—'} />
            <InfoBox label={t('herd.info.weight')} value={animal.weight ? `${Number(animal.weight)}kg` : '—'} />
            <InfoBox label={t('herd.info.birthDate')} value={animal.birth_date || '—'} />
            <InfoBox label={t('herd.info.group')} value={animal.group_name || '—'} />
            <InfoBox label={t('herd.info.dam')} value={animal.dam || '—'} />
            <InfoBox label={t('herd.info.sire')} value={animal.sire || '—'} />
          </div>
          {animal.pregnant && animal.expected_calving && (
            <div className="rounded-lg border border-gold-200 bg-gold-50 p-3">
              <p className="text-xs text-gold-700">{t('herd.expectedCalving')}</p>
              <p className="mt-0.5 font-semibold text-gold-900" data-numeric>{animal.expected_calving}</p>
            </div>
          )}
          {canEdit && (
            <div className="flex gap-2 border-t border-border pt-2">
              <Button variant="outline" size="sm" onClick={onEdit}>
                <Edit3 className="h-4 w-4" aria-hidden="true" />{t('herd.editDetails')}
              </Button>
              <Button variant="outline" size="sm" className="text-danger-600 hover:text-danger-700" onClick={onDelete}>
                <Trash2 className="h-4 w-4" aria-hidden="true" />{t('common.delete')}
              </Button>
            </div>
          )}
          <div className="rounded-lg border border-border bg-surface p-3">
            <p className="text-xs font-medium text-muted-foreground">{t('vet.chat.contactVet')}</p>
            <div className="mt-2">
              <VetContactLauncher farmId={farmId} animalId={animal.id} animalTag={animal.tag} onStarted={() => onClose()} />
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function InfoBox({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border bg-surface p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-0.5 font-semibold" data-numeric>{value}</p>
    </div>
  );
}

const STATUS_VARIANT: Record<string, 'success' | 'neutral' | 'info' | 'warning' | 'danger'> = {
  Lactating: 'success',
  Dry: 'neutral',
  Heifer: 'info',
  Calf: 'info',
  Pregnant: 'warning',
  Sick: 'danger',
  Sold: 'neutral',
  Deceased: 'neutral',
};

function StatusBadge({ status }: { status: string }) {
  const { t } = usePreferences();
  return (
    <Badge variant={STATUS_VARIANT[status] ?? 'neutral'}>
      {t(`herd.status.${status}`, status)}
    </Badge>
  );
}

function NoFarm() {
  const { t } = usePreferences();
  return (
    <EmptyState
      icon={Beef}
      title={t('dashboard.noFarmTitle')}
      description={t('herd.noFarmBody')}
      bordered={false}
      className="py-20"
    />
  );
}