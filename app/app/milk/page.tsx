'use client';

import { useEffect, useState, useCallback } from 'react';
import { Plus, Droplets, Loader2, TrendingUp, TrendingDown, BarChart3, Calendar, Pencil, Trash2, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
import { fetchRecords, createRecord, updateRecord, deleteRecord as deleteRecordFromDB } from '@/lib/offline/data-access';
import { cn } from '@/lib/utils';
import { validateMilk, logAudit, ValidationIssue } from '@/lib/validation';
import { toast } from 'sonner';
import { ValidationConfirmDialog } from '@/components/validation-confirm-dialog';
import { usePreferences } from '@/lib/preferences-context';

type Animal = { id: string; tag: string; name: string; today_milk: number; avg_milk: number; status: string };
type MilkRecord = { id: string; date: string; session: string; litres: number; notes: string; animals: { tag: string; name: string }[] | null };

type TrendRange = '7d' | '30d' | 'monthly';

function dateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getLastNDays(n: number): string[] {
  const days: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - i);
    days.push(dateStr(d));
  }
  return days;
}

function getLast6Months(): { key: string; label: string }[] {
  const months: { key: string; label: string }[] = [];
  const now = new Date();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleDateString('en', { month: 'short' });
    months.push({ key, label });
  }
  return months;
}

export default function MilkPage() {
  const { t } = usePreferences();
  const { farm } = useFarm();
  const { isOnline } = useOffline();
  const [animals, setAnimals] = useState<Animal[]>([]);
  const [records, setRecords] = useState<MilkRecord[]>([]);
  const [stats, setStats] = useState({ today: 0, week: 0, month: 0 });
  const [todayByAnimal, setTodayByAnimal] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [addOpen, setAddOpen] = useState(false);
  const [selectedCow, setSelectedCow] = useState<string>('all');
  const [editRecord, setEditRecord] = useState<MilkRecord | null>(null);
  const [deleteRecord, setDeleteRecord] = useState<MilkRecord | null>(null);

  const fetchAll = useCallback(async () => {
    if (!farm) return;
    setLoading(true);

    const now = new Date();
    now.setHours(0, 0, 0, 0);
    const today = dateStr(now);
    const weekAgo = dateStr(new Date(now.getTime() - 6 * 86400000));
    const monthStart = dateStr(new Date(now.getFullYear(), now.getMonth(), 1));

    const [animalsRes, milkRes, todayRes, weekRes, monthRes] = await Promise.all([
      supabase.from('animals').select('id, tag, name, today_milk, avg_milk, status').eq('farm_id', farm.id).order('tag'),
      supabase.from('milk_records').select('id, date, session, litres, notes, animals(tag, name)').eq('farm_id', farm.id).order('date', { ascending: false }).limit(30),
      supabase.from('milk_records').select('litres, animal_id').eq('farm_id', farm.id).eq('date', today),
      supabase.from('milk_records').select('litres').eq('farm_id', farm.id).gte('date', weekAgo),
      supabase.from('milk_records').select('litres').eq('farm_id', farm.id).gte('date', monthStart),
    ]);

    setAnimals(animalsRes.data || []);
    setRecords(milkRes.data || []);

    const sum = (arr: any[]) => arr.reduce((s, r) => s + (Number(r.litres) || 0), 0);
    setStats({
      today: sum(todayRes.data || []),
      week: sum(weekRes.data || []),
      month: sum(monthRes.data || []),
    });

    const perCow: Record<string, number> = {};
    for (const r of todayRes.data || []) {
      if (r.animal_id) {
        perCow[r.animal_id] = (perCow[r.animal_id] || 0) + (Number(r.litres) || 0);
      }
    }
    setTodayByAnimal(perCow);
    setLoading(false);
  }, [farm]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  if (!farm) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <Droplets className="h-12 w-12 text-muted-foreground mb-4" />
        <p className="text-muted-foreground">{t('milk.noFarmBody')}</p>
      </div>
    );
  }

  const lactating = animals.filter((a) => a.status === 'Lactating');
  const topProducers = [...lactating]
    .filter((a) => (todayByAnimal[a.id] || 0) > 0)
    .sort((a, b) => (todayByAnimal[b.id] || 0) - (todayByAnimal[a.id] || 0))
    .slice(0, 6);

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">{t('milk.title')}</h1>
          <p className="text-sm text-muted-foreground mt-0.5">{t('milk.subtitle')}</p>
        </div>
        <Dialog open={addOpen} onOpenChange={setAddOpen}>
          <DialogTrigger asChild>
            <Button><Plus className="h-4 w-4 mr-1.5" />{t('milk.recordMilk')}</Button>
          </DialogTrigger>
          <AddMilkDialog farmId={farm.id} animals={animals} onAdded={() => { setAddOpen(false); fetchAll(); }} />
        </Dialog>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-muted-foreground">{t('common.today')}</p>
            <Droplets className="h-3.5 w-3.5 text-accent-foreground/60" />
          </div>
          <p className="mt-1 font-display text-2xl font-bold">{stats.today.toFixed(1)}L</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{t('milk.todayFrom')}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-muted-foreground">{t('milk.statWeek')}</p>
            <TrendingUp className="h-3.5 w-3.5 text-primary/60" />
          </div>
          <p className="mt-1 font-display text-2xl font-bold">{stats.week.toFixed(1)}L</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{t('milk.last7Days')}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-muted-foreground">{t('milk.statMonth')}</p>
            <Calendar className="h-3.5 w-3.5 text-warning/60" />
          </div>
          <p className="mt-1 font-display text-2xl font-bold">{stats.month.toFixed(1)}L</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{t('milk.monthToDate')}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-muted-foreground">{t('milk.statLactating')}</p>
          </div>
          <p className="mt-1 font-display text-2xl font-bold">{lactating.length}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{lactating.length > 0 ? t('milk.avgPerCow', { value: (stats.today / lactating.length).toFixed(1) }) : t('milk.noCows')}</p>
        </Card>
      </div>

      {/* Production Trend with range selector and per-cow drill-down */}
      <CowTrendChart farmId={farm.id} animals={animals} selectedCow={selectedCow} onSelectCow={setSelectedCow} />

      <div className="grid lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium text-muted-foreground">{t('milk.topProducers')}</CardTitle>
          </CardHeader>
          <CardContent>
            {topProducers.length > 0 ? (
              <div className="space-y-2">
                {topProducers.map((cow) => (
                  <button
                    key={cow.id}
                    onClick={() => setSelectedCow(cow.id)}
                    className="flex items-center justify-between text-sm w-full hover:bg-muted/50 rounded-lg px-2 py-1 -mx-2 -my-1 transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-medium">{cow.tag}</span>
                      <span className="text-muted-foreground">{cow.name}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-semibold">{(todayByAnimal[cow.id] || 0).toFixed(1)}L</span>
                      {Number(cow.avg_milk) > 0 && (todayByAnimal[cow.id] || 0) < Number(cow.avg_milk) && (
                        <span className="flex items-center gap-0.5 text-xs text-destructive">
                          <TrendingDown className="h-3 w-3" />
                          {((1 - (todayByAnimal[cow.id] || 0) / Number(cow.avg_milk)) * 100).toFixed(0)}%
                        </span>
                      )}
                      {Number(cow.avg_milk) > 0 && (todayByAnimal[cow.id] || 0) >= Number(cow.avg_milk) && (
                        <span className="flex items-center gap-0.5 text-xs text-success">
                          <TrendingUp className="h-3 w-3" />
                          {(((todayByAnimal[cow.id] || 0) / Number(cow.avg_milk) - 1) * 100).toFixed(0)}%
                        </span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground py-4 text-center">{t('milk.noLactating')}</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium text-muted-foreground">{t('milk.recentRecords')}</CardTitle>
          </CardHeader>
          <CardContent>
            {records.length > 0 ? (
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {records.map((r) => (
                  <div key={r.id} className="flex items-center justify-between text-sm border-b border-border/50 pb-2 last:border-0">
                    <div className="flex-1 min-w-0">
                      <p className="font-medium">{Number(r.litres).toFixed(1)}L</p>
                      <p className="text-xs text-muted-foreground">
                        {(() => { const a = Array.isArray(r.animals) ? r.animals[0] : r.animals; return a ? `${a.tag} · ${a.name}` : t('milk.bulkShort'); })()} · {r.session} · {r.date}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Badge variant="secondary" className="text-xs">{r.session}</Badge>
                      <button onClick={() => setEditRecord(r)} className="text-muted-foreground hover:text-primary transition-colors p-1">
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button onClick={() => setDeleteRecord(r)} className="text-muted-foreground hover:text-destructive transition-colors p-1">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground py-4 text-center">{t('milk.noRecords')}</p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Edit Milk Record Dialog */}
      <Dialog open={!!editRecord} onOpenChange={(open) => !open && setEditRecord(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t('milk.editTitle')}</DialogTitle></DialogHeader>
          {editRecord && <EditMilkDialog record={editRecord} animals={animals} farmId={farm.id} onSaved={() => { setEditRecord(null); fetchAll(); }} />}
        </DialogContent>
      </Dialog>

      {/* Delete Milk Record Confirmation */}
      <Dialog open={!!deleteRecord} onOpenChange={(open) => !open && setDeleteRecord(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t('milk.deleteTitle')}</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">
            {t('milk.deleteBody', {
              litres: Number(deleteRecord?.litres || 0).toFixed(1),
              session: deleteRecord?.session ?? '',
              date: deleteRecord?.date ?? '',
            })}
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setDeleteRecord(null)}>{t('common.cancel')}</Button>
            <Button variant="destructive" onClick={async () => {
              if (!deleteRecord || !farm) return;
              const { queued, error } = await deleteRecordFromDB('milk_records', deleteRecord.id, farm.id);
              if (error) { toast.error(error); return; }
              if (queued) toast.info(t('milk.deleteQueued'));
              await logAudit({ farmId: farm.id, tableName: 'milk_records', recordId: deleteRecord.id, action: 'DELETE', previousValue: { ...deleteRecord } });
              setDeleteRecord(null);
              fetchAll();
            }}>
              <Trash2 className="h-4 w-4 mr-1.5" /> {t('common.delete')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CowTrendChart({ farmId, animals, selectedCow, onSelectCow }: { farmId: string; animals: Animal[]; selectedCow: string; onSelectCow: (v: string) => void }) {
  const { t } = usePreferences();
  const [trendRange, setTrendRange] = useState<TrendRange>('7d');
  const [trendData, setTrendData] = useState<{ label: string; litres: number; isToday?: boolean }[]>([]);
  const [loadingTrend, setLoadingTrend] = useState(true);

  useEffect(() => {
    (async () => {
      setLoadingTrend(true);

      let query = supabase.from('milk_records').select('date, litres').eq('farm_id', farmId);
      if (selectedCow !== 'all') {
        query = query.eq('animal_id', selectedCow);
      }

      if (trendRange === '7d') {
        const days = getLastNDays(7);
        query = query.gte('date', days[0]);
        const { data } = await query.order('date', { ascending: true });
        const byDay: Record<string, number> = {};
        for (const day of days) byDay[day] = 0;
        for (const r of data || []) {
          const key = typeof r.date === 'string' ? r.date.slice(0, 10) : dateStr(new Date(r.date));
          if (byDay[key] !== undefined) byDay[key] += Number(r.litres) || 0;
        }
        const today = dateStr(new Date());
        setTrendData(days.map((d) => ({
          label: new Date(d + 'T00:00:00').toLocaleDateString('en', { weekday: 'short' }),
          litres: Math.round(byDay[d] * 10) / 10,
          isToday: d === today,
        })));
      } else if (trendRange === '30d') {
        const days = getLastNDays(30);
        query = query.gte('date', days[0]);
        const { data } = await query.order('date', { ascending: true });
        const byDay: Record<string, number> = {};
        for (const day of days) byDay[day] = 0;
        for (const r of data || []) {
          const key = typeof r.date === 'string' ? r.date.slice(0, 10) : dateStr(new Date(r.date));
          if (byDay[key] !== undefined) byDay[key] += Number(r.litres) || 0;
        }
        const today = dateStr(new Date());
        // Group into 3-day buckets for readability
        const buckets: { label: string; litres: number; isToday?: boolean }[] = [];
        for (let i = 0; i < days.length; i += 3) {
          const bucketDays = days.slice(i, i + 3);
          const sum = bucketDays.reduce((s, d) => s + byDay[d], 0);
          const hasToday = bucketDays.includes(today);
          const startLabel = new Date(bucketDays[0] + 'T00:00:00').toLocaleDateString('en', { day: 'numeric', month: 'short' });
          buckets.push({ label: startLabel, litres: Math.round(sum * 10) / 10, isToday: hasToday });
        }
        setTrendData(buckets);
      } else {
        // Monthly: last 6 months
        const months = getLast6Months();
        const startMonth = months[0].key;
        query = query.gte('date', `${startMonth}-01`);
        const { data } = await query.order('date', { ascending: true });
        const byMonth: Record<string, number> = {};
        for (const m of months) byMonth[m.key] = 0;
        for (const r of data || []) {
          const dateVal = typeof r.date === 'string' ? r.date.slice(0, 10) : dateStr(new Date(r.date));
          const monthKey = dateVal.slice(0, 7);
          if (byMonth[monthKey] !== undefined) byMonth[monthKey] += Number(r.litres) || 0;
        }
        const currentMonth = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
        setTrendData(months.map((m) => ({
          label: m.label,
          litres: Math.round(byMonth[m.key] * 10) / 10,
          isToday: m.key === currentMonth,
        })));
      }

      setLoadingTrend(false);
    })();
  }, [farmId, selectedCow, trendRange]);

  const max = Math.max(...trendData.map((d) => d.litres), 1);
  const total = trendData.reduce((s, d) => s + d.litres, 0);
  const avg = trendData.length > 0 ? total / trendData.length : 0;
  const selectedAnimal = selectedCow !== 'all' ? animals.find((a) => a.id === selectedCow) : null;

  const rangeLabel = trendRange === '7d' ? t('milk.range7d') : trendRange === '30d' ? t('milk.range30d') : t('milk.range6m');

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
            <BarChart3 className="h-4 w-4" />
            {t('milk.productionTrend', { range: rangeLabel })}
          </CardTitle>
          <div className="flex items-center gap-2">
            <Select value={trendRange} onValueChange={(v) => setTrendRange(v as TrendRange)}>
              <SelectTrigger className="w-[110px] h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="7d">{t('milk.range7dOption')}</SelectItem>
                <SelectItem value="30d">{t('common.last30Days')}</SelectItem>
                <SelectItem value="monthly">{t('milk.rangeMonthly')}</SelectItem>
              </SelectContent>
            </Select>
            <Select value={selectedCow} onValueChange={onSelectCow}>
              <SelectTrigger className="w-[200px] h-8 text-xs">
                <SelectValue placeholder={t('milk.allCowsPlaceholder')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('milk.allCows')}</SelectItem>
                {animals.filter((a) => a.status === 'Lactating' || a.status === 'Dry' || a.status === 'Sick').map((a) => (
                  <SelectItem key={a.id} value={a.id}>{a.tag} — {a.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {loadingTrend ? (
          <div className="h-48 flex items-center justify-center">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <>
            <div className="flex items-end gap-1.5 h-40 mb-3">
              {trendData.map((r, i) => {
                const h = (r.litres / max) * 100;
                return (
                  <div key={i} className="flex-1 h-full flex flex-col min-w-0">
                    <div className="flex-1 flex items-end">
                      <div
                        className={cn(
                          'w-full rounded-t-md transition-all relative',
                          r.isToday
                            ? 'bg-gradient-to-t from-primary to-primary/60 hover:from-primary hover:to-primary/80'
                            : 'bg-gradient-to-t from-primary/60 to-primary/20 hover:from-primary/80 hover:to-primary/40',
                        )}
                        style={{ height: `${Math.max(h, 2)}%` }}
                      >
                        <span className="absolute -top-6 left-1/2 -translate-x-1/2 text-[10px] font-medium opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap">
                          {r.litres.toFixed(1)}L
                        </span>
                      </div>
                    </div>
                    <span className={cn('text-[10px] truncate w-full text-center pt-1 h-4 leading-4', r.isToday ? 'font-semibold text-foreground' : 'text-muted-foreground')}>{r.label}</span>
                  </div>
                );
              })}
            </div>
            <div className="flex items-center justify-between text-xs text-muted-foreground border-t border-border pt-3">
              <span>
                {selectedCow === 'all' ? t('milk.herdTotal') : `${selectedAnimal?.tag || ''} · ${selectedAnimal?.name || ''}`}
              </span>
              <div className="flex items-center gap-4">
                <span>{t('common.total')}: <span className="font-semibold text-foreground">{total.toFixed(1)}L</span></span>
                <span>{t('milk.avgLabel')}: <span className="font-semibold text-foreground">{avg.toFixed(1)}L</span></span>
              </div>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function AddMilkDialog({ farmId, animals, onAdded }: { farmId: string; animals: Animal[]; onAdded: () => void }) {
  const { t } = usePreferences();
  const [animalId, setAnimalId] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [session, setSession] = useState('Morning');
  const [litres, setLitres] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [pendingIssues, setPendingIssues] = useState<ValidationIssue[]>([]);

  const doInsert = async (reason: string) => {
    const litresNum = parseFloat(litres);
    const insertData: any = {
      farm_id: farmId,
      date,
      session,
      litres: litresNum,
      notes: notes.trim(),
    };
    if (animalId) {
      insertData.animal_id = animalId;
    }

    const { id: insertedId, queued, error: insertError } = await createRecord('milk_records', insertData);
    if (insertError) {
      setError(insertError);
      setLoading(false);
      return;
    }
    if (queued) toast.info(t('milk.savedOffline'));

    if (animalId) {
      const animal = animals.find((a) => a.id === animalId);
      if (animal) {
        const isSameDay = date === new Date().toISOString().slice(0, 10);
        const newToday = isSameDay ? (Number(animal.today_milk) || 0) + litresNum : litresNum;
        const newAvg = Number(animal.avg_milk) > 0 ? (Number(animal.avg_milk) * 0.9 + litresNum * 0.1) : litresNum;
        await updateRecord('animals', animalId, { today_milk: newToday, avg_milk: newAvg });
      }
    }

    await logAudit({ farmId, tableName: 'milk_records', recordId: insertedId, action: 'INSERT', newValue: { animalId, date, session, litres } });
    setLoading(false);
    onAdded();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!litres || parseFloat(litres) <= 0) {
      setError(t('milk.enterLitres'));
      return;
    }
    setLoading(true);
    setError('');

    const result = await validateMilk({ farmId, animalId, date, session, litres });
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
        <DialogTitle>{t('milk.recordMilk')}</DialogTitle>
      </DialogHeader>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="animal">{t('milk.label.animal')}</Label>
          <Select value={animalId} onValueChange={setAnimalId}>
            <SelectTrigger><SelectValue placeholder={t('milk.selectCow')} /></SelectTrigger>
            <SelectContent>
              {animals.filter((a) => a.status === 'Lactating' || a.status === 'Sick').map((a) => (
                <SelectItem key={a.id} value={a.id}>{a.tag} — {a.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <Label htmlFor="date">{t('common.date')}</Label>
            <Input id="date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="session">{t('milk.label.session')}</Label>
            <Select value={session} onValueChange={setSession}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="Morning">{t('milk.session.Morning')}</SelectItem>
                <SelectItem value="Afternoon">{t('milk.session.Afternoon')}</SelectItem>
                <SelectItem value="Evening">{t('milk.session.Evening')}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="litres">{t('milk.label.litresRequired')}</Label>
          <Input id="litres" type="number" step="0.1" value={litres} onChange={(e) => setLitres(e.target.value)} placeholder="24.2" required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="notes">{t('common.notes')}</Label>
          <Input id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t('milk.notesPlaceholder')} />
        </div>
        {error && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>}
        <Button type="submit" className="w-full" disabled={loading}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : t('milk.saveRecord')}
        </Button>
      </form>
      <ValidationConfirmDialog
        open={pendingIssues.length > 0}
        issues={pendingIssues}
        onConfirm={handleConfirm}
        onCancel={() => setPendingIssues([])}
        loading={loading}
        title={t('milk.reviewTitle')}
      />
    </DialogContent>
  );
}

function EditMilkDialog({ record, animals, farmId, onSaved }: { record: MilkRecord; animals: Animal[]; farmId: string; onSaved: () => void }) {
  const { t } = usePreferences();
  const [animalId, setAnimalId] = useState(record.animals ? (Array.isArray(record.animals) ? '' : '') : '');
  const [date, setDate] = useState(record.date);
  const [session, setSession] = useState(record.session);
  const [litres, setLitres] = useState(String(record.litres));
  const [notes, setNotes] = useState(record.notes || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!litres || parseFloat(litres) <= 0) { setError(t('milk.enterLitres')); return; }
    setLoading(true);
    setError('');
    const prev = { ...record };
    const updateData: any = {
      date,
      session,
      litres: parseFloat(litres),
      notes: notes.trim(),
    };
    if (animalId) {
      updateData.animal_id = animalId;
    } else {
      updateData.animal_id = null;
    }
    const { queued, error: updateError } = await updateRecord('milk_records', record.id, updateData);
    if (updateError) {
      setError(updateError);
      setLoading(false);
      return;
    }
    if (queued) toast.info(t('milk.updatedOffline'));
    await logAudit({ farmId, tableName: 'milk_records', recordId: record.id, action: 'UPDATE', previousValue: prev, newValue: { date, session, litres, animalId } });
    setLoading(false);
    onSaved();
  };

  return (
    <form onSubmit={handleSave} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="edit-animal">{t('milk.label.animal')}</Label>
        <Select value={animalId} onValueChange={setAnimalId}>
          <SelectTrigger><SelectValue placeholder={t('milk.selectCow')} /></SelectTrigger>
          <SelectContent>
            <SelectItem value="">{t('milk.bulkOption')}</SelectItem>
            {animals.filter((a) => a.status === 'Lactating' || a.status === 'Sick').map((a) => (
              <SelectItem key={a.id} value={a.id}>{a.tag} — {a.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label htmlFor="edit-milk-date">{t('common.date')}</Label>
          <Input id="edit-milk-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="edit-session">{t('milk.label.session')}</Label>
          <Select value={session} onValueChange={setSession}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="Morning">{t('milk.session.Morning')}</SelectItem>
              <SelectItem value="Afternoon">{t('milk.session.Afternoon')}</SelectItem>
              <SelectItem value="Evening">{t('milk.session.Evening')}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="edit-litres">{t('milk.label.litres')}</Label>
        <Input id="edit-litres" type="number" step="0.1" value={litres} onChange={(e) => setLitres(e.target.value)} required />
      </div>
      <div className="space-y-2">
        <Label htmlFor="edit-notes">{t('common.notes')}</Label>
        <Input id="edit-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
      {error && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>}
      <Button type="submit" className="w-full" disabled={loading}>
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4 mr-1.5" />}
        {t('milk.saveChanges')}
      </Button>
    </form>
  );
}
