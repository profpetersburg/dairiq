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
 const average=points.length?total/points.length:0;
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
