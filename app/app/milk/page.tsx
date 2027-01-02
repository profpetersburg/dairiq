'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { Plus, Droplets, Loader2, BarChart3, Calendar, Pencil, Trash2, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
import { logAudit } from '@/lib/validation';
import { toast } from 'sonner';
import { AddMilkDialog } from '@/components/app/add-milk-dialog';
import { calendarDays, monthStart } from '@/lib/farm-date';
import { useFarmToday } from '@/lib/use-farm-today';
import { usePreferences } from '@/lib/preferences-context';
import { MilkProductionTrend } from '@/components/app/milk-production-trend';
import { aggregateMilkTrend, milkDailyPeriods, milkMonthlyPeriods, attributeMilk, lactatingMilkMetrics, type MilkAttributionRecord, type MilkTrendPoint, type MilkTrendRange } from '@/lib/milk-trend';

type Animal = { id: string; tag: string; name: string; today_milk: number; avg_milk: number; status: string };
type MilkRecord = { id: string; animal_id: string | null; date: string; session: string; litres: number; notes: string; animals: { tag: string; name: string }[] | null };

type TrendRange = MilkTrendRange;

function getLast6Months(today: string): { key: string; label: string }[] {
  return Array.from({ length: 6 }, (_, index) => {
    const date = new Date(monthStart(today) + 'T00:00:00Z');
    date.setUTCMonth(date.getUTCMonth() - (5 - index));
    return { key: date.toISOString().slice(0, 7), label: date.toLocaleDateString('en', { month: 'short', timeZone: 'UTC' }) };
  });
}

// REST returns a limited page by default; stable ordering avoids missing milk rows.
async function fetchMilkRows(farmId:string, start:string, end:string):Promise<MilkAttributionRecord[]> {
  const rows:MilkAttributionRecord[]=[];
  for(let offset=0;;offset+=500){
    const {data,error}=await supabase.from('milk_records').select('id,date,session,animal_id,litres')
      .eq('farm_id',farmId).gte('date',start).lte('date',end).order('date').order('id').range(offset,offset+499);
    if(error) throw error;
    rows.push(...(data||[]));
    if(!data||data.length<500)return rows;
  }
}
// A truncated herd can make a multi-cow farm look like a single-cow farm.
async function fetchMilkAnimals(farmId:string):Promise<Animal[]> {
  const rows:Animal[]=[];
  for(let offset=0;;offset+=500){
    const {data,error}=await supabase.from('animals').select('id,tag,name,today_milk,avg_milk,status')
      .eq('farm_id',farmId).order('tag').order('id').range(offset,offset+499);
    if(error)throw error;
    rows.push(...(data||[]));
    if(!data||data.length<500)return rows;
  }
}
export default function MilkPage() {
  const { farm } = useFarm();
  return <MilkPageContent key={farm?.id ?? 'no-farm'}/>;
}
function MilkPageContent() {
  const { t } = usePreferences();
  const { farm } = useFarm();
  const today = useFarmToday(farm?.timezone);
  const [revision, setRevision] = useState(0);
  const { isOnline } = useOffline();
  const [animals, setAnimals] = useState<Animal[]>([]);
  const [records, setRecords] = useState<MilkRecord[]>([]);
  const [stats, setStats] = useState({ today: 0, month: 0 });
  const [weekRecords, setWeekRecords] = useState<MilkAttributionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [metricsError, setMetricsError] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [selectedCow, setSelectedCow] = useState<string>('all');
  const [editRecord, setEditRecord] = useState<MilkRecord | null>(null);
  const [deleteRecord, setDeleteRecord] = useState<MilkRecord | null>(null);

  const request = useRef(0);
  const fetchAll = useCallback(async () => {
    if (!farm) return;
    const requestId=++request.current;
    setLoading(true);
    setMetricsError(false);
    try {
    const [herd, milkRes, weekRows, monthRows] = await Promise.all([
      fetchMilkAnimals(farm.id),
      supabase.from('milk_records').select('id, animal_id, date, session, litres, notes, animals(tag, name)').eq('farm_id', farm.id).order('date', { ascending: false }).limit(30),
      fetchMilkRows(farm.id, calendarDays(today, 7)[0], today),
      fetchMilkRows(farm.id, monthStart(today), today),
    ]);

    if(request.current!==requestId)return;
    if(milkRes.error) throw new Error('Milk records could not load');
    setAnimals(herd);
    setRecords(milkRes.data || []);

    const sum = (arr: any[]) => arr.reduce((s, r) => s + (Number(r.litres) || 0), 0);
    setStats({
      today: sum(weekRows.filter(r=>r.date===today)),
      month: sum(monthRows),
    });

    setWeekRecords(weekRows);
    setRevision((value) => value + 1);
    } catch { if(request.current===requestId){setMetricsError(true);setAnimals([]);} } finally { if(request.current===requestId)setLoading(false); }
  }, [farm, today]);

  useEffect(() => { fetchAll(); return ()=>{request.current++;}; }, [fetchAll]);
  useEffect(() => { setSelectedCow('all'); }, [farm?.id]);

  if (!farm) {
    return (
      <EmptyState
        icon={Droplets}
        title={t('milk.title')}
        description={t('milk.noFarmBody')}
        bordered={false}
        className="py-20"
      />
    );
  }

  const lactating = animals.filter((a) => a.status === 'Lactating');
  const metrics = lactatingMilkMetrics(weekRecords, animals, today);
  const topProducers = (metricsError || loading ? [] : metrics.producers).flatMap(p => { const cow = animals.find(a=>a.id===p.id); return cow ? [{...cow,...p}] : []; });

  return (
    <div className="mx-auto max-w-[90rem] space-y-6">
      <PageHeader
        title={t('milk.title')}
        description={t('milk.subtitle')}
        actions={
          <Dialog open={addOpen} onOpenChange={setAddOpen}>
            <DialogTrigger asChild>
              <Button>
                <Plus className="h-4 w-4" aria-hidden="true" />
                {t('milk.recordMilk')}
              </Button>
            </DialogTrigger>
            {addOpen && <AddMilkDialog key={farm.id} farmId={farm.id} timezone={farm.timezone} animals={animals} onAdded={() => { setAddOpen(false); fetchAll(); }} />}
          </Dialog>
        }
      />

      {metricsError && <div role="alert" className="flex items-center justify-between gap-2 rounded-xl border p-3"><span>{t('milk.trendError')}</span><Button variant="outline" onClick={fetchAll}>{t('common.retry')}</Button></div>}
      {!loading && !metricsError && <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
        <StatTile label={t('common.today')} value={`${stats.today.toFixed(1)}L`} hint={t('milk.todayFrom')} icon={Droplets} tone="primary" />
        <StatTile label={t('milk.statMonth')} value={`${stats.month.toFixed(1)}L`} hint={t('milk.monthToDate')} icon={Calendar} tone="accent" />
        <StatTile label={t('milk.statLactating')} value={lactating.length} hint={metrics.average !== null ? t('milk.avgPerCowToday', { value: metrics.average.toFixed(1) }) : lactating.length ? t('milk.noTodayMilk') : t('milk.noCows')} icon={BarChart3} tone="success" />
      </div>}

      {/* Production Trend with range selector and per-cow drill-down */}
      <CowTrendChart today={today} revision={revision} farmId={farm.id} animals={animals} selectedCow={selectedCow} onSelectCow={setSelectedCow} />

      <div className="grid lg:grid-cols-2 gap-4">
        <Card variant="interactive" className="rounded-2xl border-border/80 shadow-[0_1px_3px_rgba(15,61,46,0.035)]">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium text-muted-foreground">{t('milk.topProducers')}</CardTitle>
            <p className="text-xs text-muted-foreground">{t('milk.topProducersWeek')}</p>
          </CardHeader>
          <CardContent>
            {loading ? <p className="py-6 text-center text-sm text-muted-foreground">{t('milk.trendLoading')}</p> : metricsError ? <p className="py-6 text-center text-sm text-muted-foreground">{t('milk.trendError')}</p> : topProducers.length > 0 ? (
              <div className="space-y-1">
                {topProducers.map((cow) => (
                  <button
                    key={cow.id}
                    onClick={() => setSelectedCow(cow.id)}
                    className="flex min-h-touch w-full items-center justify-between rounded-lg px-2 text-sm transition-colors hover:bg-muted/60"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-medium">{cow.tag}</span>
                      <span className="text-muted-foreground">{cow.name}</span>
                    </div>
                    <div className="flex flex-col items-end gap-0.5">
                      <span className="font-semibold" data-numeric>{cow.litres.toFixed(1)}L</span>
                      {cow.inferred && <span className="text-xs text-muted-foreground">{t('milk.estimatedBulk')}</span>}
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <p className="py-6 text-center text-sm text-muted-foreground">{t(lactating.length ? 'milk.noProducerRecords' : 'milk.noLactating')}</p>
            )}
            {!loading && !metricsError && metrics.unallocatedBulk && <p className="mt-3 text-xs text-muted-foreground">{t('milk.unallocatedBulk')}</p>}
            {topProducers.some(cow=>cow.inferred) && <p className="mt-3 text-xs text-muted-foreground">{t('milk.bulkEstimateNote')}</p>}
          </CardContent>
        </Card>

        <Card variant="interactive">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium text-muted-foreground">{t('milk.recentRecords')}</CardTitle>
          </CardHeader>
          <CardContent>
            {records.length > 0 ? (
              <div className="max-h-64 space-y-2 overflow-y-auto">
                {records.map((r) => (
                  <div key={r.id} className="flex items-center justify-between gap-3 border-b border-border/50 py-2.5 text-sm last:border-0">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium" data-numeric>{Number(r.litres).toFixed(1)}L</p>
                      <p className="text-xs text-muted-foreground">
                        {(() => { const a = Array.isArray(r.animals) ? r.animals[0] : r.animals; return a ? `${a.tag} · ${a.name}` : t('milk.bulkShort'); })()} · {r.date}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Badge variant="neutral" className="text-xs">{r.session}</Badge>
                      <button
                        onClick={() => setEditRecord(r)}
                        className="flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-brand-700"
                        aria-label={t('milk.editTitle')}
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        onClick={() => setDeleteRecord(r)}
                        className="flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-danger-50 hover:text-danger-700"
                        aria-label={t('milk.deleteTitle')}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="py-6 text-center text-sm text-muted-foreground">{t('milk.noRecords')}</p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Edit Milk Record Dialog */}
      <Dialog open={!!editRecord} onOpenChange={(open) => !open && setEditRecord(null)}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-h-[90vh]">
          <DialogHeader><DialogTitle>{t('milk.editTitle')}</DialogTitle></DialogHeader>
          {editRecord && <EditMilkDialog record={editRecord} animals={animals} farmId={farm.id} onSaved={() => { setEditRecord(null); fetchAll(); }} />}
        </DialogContent>
      </Dialog>

      {/* Delete Milk Record Confirmation */}
      <Dialog open={!!deleteRecord} onOpenChange={(open) => !open && setDeleteRecord(null)}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-h-[90vh]">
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
              <Trash2 className="h-4 w-4" aria-hidden="true" /> {t('common.delete')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CowTrendChart({ farmId, animals, selectedCow, onSelectCow, today, revision }: { today: string; revision: number; farmId: string; animals: Animal[]; selectedCow: string; onSelectCow: (v: string) => void }) {
  const { t, language } = usePreferences();
  const [trendRange, setTrendRange] = useState<TrendRange>('7d');
  const [retry, setRetry] = useState(0);
  const animalScope=animals.map(a=>a.id+':'+a.status).sort().join(',');
  const scope = [farmId, selectedCow, trendRange, today, revision, language, retry, animalScope].join(':');
  const [result, setResult] = useState<{scope:string; points:MilkTrendPoint[]; error:boolean; inferred?:boolean}|null>(null);
  const loadingTrend = result?.scope !== scope;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const periods = trendRange === '7d'
          ? milkDailyPeriods(calendarDays(today, 7), today, '7d', language)
          : trendRange === '30d'
            ? milkDailyPeriods(calendarDays(today, 30), today, '30d', language)
            : milkMonthlyPeriods(getLast6Months(today).map(m => m.key), today, language);
        const data = await fetchMilkRows(farmId, periods[0].start, today);
        const attributed = selectedCow === 'all' ? [] : attributeMilk(data, animals).filter(r=>r.attributedAnimalId===selectedCow);
        if (cancelled) return;
        setResult({scope, points:aggregateMilkTrend(periods, selectedCow === 'all' ? data : attributed), error:false, inferred:attributed.some(r=>r.inferred)});
      } catch {
        if (!cancelled) setResult({scope,points:[],error:true});
      }
    })();
    return () => { cancelled = true; };
  }, [farmId, selectedCow, trendRange, today, revision, language, retry, scope, animals]);

  const selectedAnimal = selectedCow !== 'all' ? animals.find((a) => a.id === selectedCow) : null;
  const rangeLabel = trendRange === '7d' ? t('milk.range7d') : trendRange === '30d' ? t('milk.range30d') : t('milk.range6m');
  const rangeChoices: {value:TrendRange;label:string}[] = [
    {value:'7d',label:t('milk.trend7Days')},
    {value:'30d',label:t('milk.trend30Days')},
    {value:'monthly',label:t('milk.trend6Months')},
  ];
  return (
    <Card className="min-w-0 overflow-hidden rounded-2xl border-border/80 shadow-[0_1px_3px_rgba(15,61,46,0.035)]">
      <CardHeader className="space-y-4 pb-4">
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><BarChart3 className="h-5 w-5" aria-hidden="true"/></span>
            <div className="min-w-0">
              <CardTitle className="text-base font-semibold sm:text-lg">{t('milk.productionTrend', { range: rangeLabel })}</CardTitle>
              <p className="mt-1 break-words text-xs text-muted-foreground sm:text-sm">{selectedCow === 'all' ? t('milk.herdTotal') : selectedAnimal ? `${selectedAnimal.tag} · ${selectedAnimal.name}` : t('milk.selectCow')}</p>
            </div>
          </div>
          <div role="group" aria-label={t('milk.trendRangeLabel')} className="grid w-full grid-cols-3 gap-1 rounded-xl bg-muted/60 p-1 sm:w-auto sm:min-w-60">
            {rangeChoices.map(choice=><button key={choice.value} type="button" aria-pressed={trendRange===choice.value} onClick={()=>setTrendRange(choice.value)} className={cn('min-h-11 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:px-3 sm:text-sm',trendRange===choice.value?'bg-card text-primary shadow-sm':'text-muted-foreground hover:text-foreground')}>{choice.label}</button>)}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={selectedCow} onValueChange={onSelectCow}>
            <SelectTrigger className="h-11 w-full min-w-0 rounded-xl text-sm sm:w-[240px]" aria-label={t('milk.trendCowFilter')}>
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
      </CardHeader>
      <CardContent className="min-w-0">
        {loadingTrend ? (
          <div role="status" aria-label={t('milk.trendLoading')} className="flex h-56 items-center justify-center rounded-2xl bg-muted/25">
            <Loader2 className="h-5 w-5 animate-spin text-primary" aria-hidden="true"/>
          </div>
        ) : result?.error ? (
          <div role="alert" className="space-y-3 rounded-2xl border border-border bg-muted/25 p-6 text-center">
            <p className="text-sm text-muted-foreground">{t('milk.trendError')}</p>
            <Button variant="outline" size="sm" onClick={()=>setRetry(v=>v+1)}>{t('common.retry')}</Button>
          </div>
        ) : (
          <><MilkProductionTrend points={result?.points || []} range={trendRange} locale={language} t={t}/>{result?.inferred && <p className="mt-3 text-xs text-muted-foreground">{t('milk.bulkEstimateNote')}</p>}</>
        )}
      </CardContent>
    </Card>
  );
}

function EditMilkDialog({ record, animals, farmId, onSaved }: { record: MilkRecord; animals: Animal[]; farmId: string; onSaved: () => void }) {
  const { t } = usePreferences();
  const [animalId, setAnimalId] = useState(record.animal_id || '__none__');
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
    if (animalId && animalId !== '__none__') {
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
            <SelectItem value="__none__">{t('milk.bulkOption')}</SelectItem>
            {animals.filter((a) => a.status === 'Lactating' || a.status === 'Sick').map((a) => (
              <SelectItem key={a.id} value={a.id}>{a.tag} — {a.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
