export type MilkTrendRange = '7d' | '30d' | 'monthly';
export type MilkPeriod = {key:string; start:string; end:string; label:string; detailLabel:string; isCurrent:boolean};
export type MilkTrendPoint = MilkPeriod & {litres:number; hasRecords:boolean};
type MilkTrendRecord = {date:string; litres:number|string|null};

const dateLabel = (iso:string, locale:string, options:Intl.DateTimeFormatOptions) =>
 new Date(iso+'T00:00:00Z').toLocaleDateString(locale,{...options,timeZone:'UTC'});
const full = (iso:string, locale:string) => dateLabel(iso,locale,{weekday:'short',day:'numeric',month:'short',year:'numeric'});

export function milkDailyPeriods(days:string[], today:string, range:'7d'|'30d', locale:string): MilkPeriod[] {
 const size = range==='7d'?1:3;
 const periods:MilkPeriod[]=[];
 for(let i=0;i<days.length;i+=size){
  const slice=days.slice(i,i+size), start=slice[0], end=slice[slice.length-1];
  periods.push({
   key:start,start,end,isCurrent:slice.includes(today),
   label:dateLabel(start,locale,range==='7d'?{weekday:'short'}:{day:'numeric',month:'short'}),
   detailLabel:start===end?full(start,locale):full(start,locale)+' – '+full(end,locale),
  });
 }
 return periods;
}

export function milkMonthlyPeriods(months:string[], today:string, locale:string): MilkPeriod[] {
 return months.map(key=>{
  const start=key+'-01', date=new Date(start+'T00:00:00Z');
  date.setUTCMonth(date.getUTCMonth()+1,0);
  const end=key===today.slice(0,7)?today:date.toISOString().slice(0,10);
  return {key,start,end,label:dateLabel(start,locale,{month:'short'}),detailLabel:dateLabel(start,locale,{month:'long',year:'numeric'}),isCurrent:key===today.slice(0,7)};
 });
}
// Preserve existing date-bucket totals, rounding each bucket to one decimal.
// A missing record is different from a record of zero; neither creates a positive bar.
export function aggregateMilkTrend(periods:MilkPeriod[], records:MilkTrendRecord[]):MilkTrendPoint[]{
 return periods.map(period=>{
  const rows=records.filter(r=>r.date.slice(0,10)>=period.start&&r.date.slice(0,10)<=period.end);
  return {...period,litres:Math.round(rows.reduce((sum,r)=>sum+(Number(r.litres)||0),0)*10)/10,hasRecords:rows.length>0};
 });
}
export function milkTrendSummary(points:MilkTrendPoint[]){
 const total=points.reduce((sum,p)=>sum+p.litres,0);
 const recorded=points.filter(p=>p.hasRecords).length;
 const average=recorded?total/recorded:0;
 const peak=points.filter(p=>p.hasRecords).reduce<MilkTrendPoint|null>((best,p)=>!best||p.litres>best.litres?p:best,null);
 return {total,average,peak,hasRecords:points.some(p=>p.hasRecords)};
}
export function milkTrendAxis(max:number){
 if (!Number.isFinite(max)||max<=0) return 1;
 const power=10**Math.floor(Math.log10(max));
 const normalized=max/power;
 const nice=[1,2,2.5,5,10].find(v=>v>=normalized)??10;
 return Math.max(max,nice*power);
}

export type MilkAttributionRecord = MilkTrendRecord & {animal_id:string|null;session:string};
export type MilkAttributionAnimal = {id:string;status:string};
const amount=(r:MilkAttributionRecord)=>Number(r.litres)||0;

// Bulk records remain farm totals. Only infer an individual's share if there is
// one current lactating cow, no potentially milking sick cow, no other named
// producer that day and no overlapping named record in the same session.
// Never persist this inference or distribute a multi-cow tank total.
export function attributeMilk(records:MilkAttributionRecord[], animals:MilkAttributionAnimal[]){
 const lactating=animals.filter(a=>a.status==='Lactating');
 const sole=lactating.length===1&&!animals.some(a=>a.status==='Sick')?lactating[0].id:null;
 const otherDays=new Set(records.filter(r=>r.animal_id&&r.animal_id!==sole).map(r=>r.date));
 const directSessions=new Set(records.filter(r=>r.animal_id).map(r=>r.date+'|'+r.session));
 return records.map(r=>{
  const inferred=!r.animal_id&&sole!==null&&!otherDays.has(r.date)&&!directSessions.has(r.date+'|'+r.session);
  return {...r,attributedAnimalId:r.animal_id??(inferred?sole:null),inferred};
 });
}
export function lactatingMilkMetrics(records:MilkAttributionRecord[], animals:MilkAttributionAnimal[], today:string){
 const lactating=animals.filter(a=>a.status==='Lactating');
 const ids=new Set(lactating.map(a=>a.id));
 const todayRows=records.filter(r=>r.date===today);
 // Count the farm's saved bulk once and only individually recorded milk from
 // lactating animals. This is a herd-level average, not a per-cow measurement.
 const eligible=todayRows.filter(r=>!r.animal_id||ids.has(r.animal_id));
 const attributed=attributeMilk(records,animals);
 const totals=new Map<string,{litres:number;inferred:boolean}>();
 for(const r of attributed){
  if(!r.attributedAnimalId||!ids.has(r.attributedAnimalId))continue;
  const v=totals.get(r.attributedAnimalId)??{litres:0,inferred:false};
  totals.set(r.attributedAnimalId,{litres:v.litres+amount(r),inferred:v.inferred||r.inferred});
 }
 const producers=lactating.flatMap(a=>{
  const v=totals.get(a.id);
  return v&&v.litres>0?[{id:a.id,...v}]:[];
 }).sort((a,b)=>b.litres-a.litres||a.id.localeCompare(b.id)).slice(0,6);
 return {average:lactating.length&&eligible.length?eligible.reduce((s,r)=>s+amount(r),0)/lactating.length:null,
  producers,unallocatedBulk:attributed.some(r=>!r.animal_id&&!r.inferred&&amount(r)>0)};
}
