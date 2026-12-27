import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {localPlan,safeModelPlan,parsePlan,currentDate,dateRange,redactQuestion,feedTotals} from '../../supabase/functions/farmer-assistant/core.ts';
import {answer} from '../../supabase/functions/farmer-assistant/analysis.ts';
const now=new Date('2026-12-24T22:00:00Z');
const farm={timezone:'Africa/Nairobi',currency:'KES'};
const row=(id,fields,farm_id='farm-a')=>({id,farm_id,...fields});
function dbOf(tables,failTable){
 const calls=[];
 return {calls,from(table){
  calls.push(table);let result=[...(tables[table]||[])];
  const q={select(){return q},eq(k,v){result=result.filter(r=>r[k]===v);return q},gte(k,v){result=result.filter(r=>r[k]>=v);return q},lte(k,v){result=result.filter(r=>r[k]<=v);return q},lt(k,v){result=result.filter(r=>r[k]<v);return q},order(){result.sort((a,b)=>String(a.id).localeCompare(String(b.id)));return q},range(a,b){return Promise.resolve(table===failTable?{error:{message:'failed'},data:null}:{data:result.slice(a,b+1),error:null})}};
  return q;
 }};
}
const animal=row('a',{tag:'A104',name:'Daisy',status:'Lactating',pregnant:false,sold_date:null,deceased_date:null,today_milk:999});
const make=(intent,period='today',extra={})=>({intent,period,language:'en',...extra});
test('built-in routing fixes feed precedence, natural dates and Kiswahili',()=>{
 assert.equal(localPlan('Is feed affecting my milk production?','en').intent,'feed');
 assert.equal(localPlan('How much milk did I record yesterday?','en').intent,'milk');
 assert.equal(localPlan('How much milk did I record yesterday?','en').period,'yesterday');
 assert.equal(localPlan('What did I spend on feed last week?','en').intent,'finance');
 assert.equal(localPlan('Which cows are due to calve next month?','en').period,'next_month');
 assert.equal(localPlan("Ni ng'ombe wangapi walio wagonjwa?",'en').intent,'health');
 assert.equal(localPlan('Nimepata maziwa kiasi gani leo?','en').language,'sw');
});
test('follow-ups retain structured intent; model output is allowlisted and cannot create a draft',()=>{
 const prior=make('milk','today');assert.equal(localPlan('What about yesterday?','en',prior).period,'yesterday');
 assert.equal(localPlan('For Daisy?','en',prior).animal,'Daisy');
 assert.equal(parsePlan({intent:'sql',period:'today'},'en'),null);
 assert.deepEqual(safeModelPlan({intent:'record_milk',period:'today',litres:50},'show milk','en',prior),prior);
 assert.equal(safeModelPlan({intent:'milk',period:'today'},'what antibiotic dose?','en',localPlan('what antibiotic dose?','en')).intent,'vet_safety');
});
test('redacts sensitive inputs before interpretation; preserves ordinary milk amounts',()=>{
 const r=redactQuestion('Daisy 12 litres, kevin@example.com +254712345678 token sk-abcdefghijklmnopqrst');
 assert.ok(r.includes('12 litres'));assert.ok(!r.includes('example.com'));assert.ok(!r.includes('254712345678'));assert.ok(!r.includes('abcdefghijklmnopqrst'));
});
test('farm calendar dates across midnight, leap and month boundaries',()=>{
 assert.equal(currentDate(now,'Africa/Nairobi'),'2026-12-25');
 assert.deepEqual(dateRange('2028-03-01','last_month'),{from:'2028-02-01',to:'2028-02-29'});
 assert.deepEqual(dateRange('2026-12-25','last7'),{from:'2026-12-18',to:'2026-12-24'});
 assert.deepEqual(dateRange('2026-12-25','next_month'),{from:'2027-01-01',to:'2027-01-31'});
});
test('milk uses saved records only, farm scope, correct dates and per-animal totals',async()=>{
 const db=dbOf({animals:[animal],milk_records:[row('m1',{date:'2026-12-25',animal_id:'a',litres:12,animals:{tag:'A104',name:'Daisy'}}),row('m2',{date:'2026-12-25',animal_id:'a',litres:3,animals:{tag:'A104',name:'Daisy'}}),row('m3',{date:'2026-12-24',animal_id:'a',litres:90}),row('m4',{date:'2026-12-25',animal_id:'a',litres:888},'farm-b')]});
 const res=await answer(db,'farm-a',farm,make('milk'),true,true,now);
 assert.equal(res.metrics[0].value,'15.0 L');assert.equal(res.period,'2026-12-25');assert.deepEqual(db.calls,['milk_records']);
 const specific=await answer(db,'farm-a',farm,make('milk','today',{animal:'A104'}),true,true,now);assert.equal(specific.metrics[0].value,'15.0 L');
});
test('missing data is not shown as zero, and database errors fail explicitly',async()=>{
 const db=dbOf({milk_records:[]});const out=await answer(db,'farm-a',farm,make('milk'),true,true,now);assert.match(out.summary,/No saved records/);assert.deepEqual(out.metrics,[]);
 await assert.rejects(()=>answer(dbOf({},'milk_records'),'farm-a',farm,make('milk'),true,true,now),/records_unavailable/);
});
test('finance permission prevents any financial reads, and recorded costs are calculated',async()=>{
 const denied=dbOf({});const r=await answer(denied,'farm-a',farm,make('finance','this_month'),false,true,now);assert.match(r.title,/restricted/);assert.deepEqual(denied.calls,[]);
 const db=dbOf({expenses:[row('e',{date:'2026-12-20',category:'Feed',amount:100})],milk_sales:[row('s',{date:'2026-12-20',total:200,litres:20})]});
 const f=await answer(db,'farm-a',farm,make('finance','this_month'),true,true,now);assert.equal(f.metrics.find(m=>m.label==='Recorded margin').value,'KES 100.00');assert.equal(f.metrics.find(m=>m.label==='Expense per litre sold').value,'KES 5.00');
});
test('feed consumption keeps individual feed units separated',()=>{
 const inventory=[{id:'a',name:'Concentrate',unit:'kg'},{id:'b',name:'Water',unit:'L'}];
 const r=feedTotals([{feed_inventory_id:'a',type:'CONSUME',quantity:20},{feed_inventory_id:'b',type:'CONSUME',quantity:100},{feed_inventory_id:'a',type:'IN',quantity:50}],inventory);
 assert.deepEqual(r.map(a=>[a.unit,a.quantity]),[['kg',20],['L',100]]);
});
test('milk trend with missing prior records cannot claim a decline',async()=>{
 const db=dbOf({milk_records:[row('m1',{date:'2026-12-24',litres:12,animal_id:'a'})]});
 const r=await answer(db,'farm-a',farm,make('milk_trend','last7'),true,true,now);assert.match(r.summary,/not enough records/);
});
test('draft requires an explicit record command, exact animal, amount and session; never writes',async()=>{
 const p=localPlan('Record 12 litres for Daisy this morning','en');assert.equal(p.intent,'record_milk');assert.equal(p.animal,'Daisy');assert.equal(p.litres,12);
 const s=localPlan('Rekodi lita 12 kwa Daisy asubuhi leo','sw');assert.equal(s.litres,12);assert.equal(s.session,'Morning');
 const db=dbOf({animals:[animal]});const denied=await answer(db,'farm-a',farm,p,true,false,now);assert.equal(denied.draft,undefined);assert.equal(db.calls.length,0);
 const res=await answer(db,'farm-a',farm,p,true,true,now);assert.equal(res.draft.litres,12);assert.equal(res.draft.animalId,'a');assert.deepEqual(db.calls,['animals']);assert.match(res.summary,/Nothing has been saved/);
 await assert.rejects(()=>answer(dbOf({animals:[animal,row('b',{...animal,id:'b',tag:'A105'})]}),'farm-a',farm,p,true,true,now),/ambiguous_animal/);
});
test('medical safety response never retrieves records or produces drug advice',async()=>{
 const db=dbOf({});const r=await answer(db,'farm-a',farm,make('vet_safety'),true,true,now);assert.match(r.summary,/cannot diagnose/);assert.deepEqual(db.calls,[]);
});
test('edge authentication, server metering, no service key or arbitrary tools; scoped UI state',()=>{
 const src=readFileSync(new URL('../../supabase/functions/farmer-assistant/index.ts',import.meta.url),'utf8');
 const ui=readFileSync(new URL('../../app/app/ai/page.tsx',import.meta.url),'utf8');
 const a=readFileSync(new URL('../../supabase/functions/farmer-assistant/analysis.ts',import.meta.url),'utf8');
 assert.ok(src.indexOf('auth.getUser')<src.indexOf("db.rpc('reserve_farmer_assistant_request'"));
 assert.ok(src.indexOf("db.rpc('reserve_farmer_assistant_request'")<src.indexOf('await interpret(body.question'));
 assert.doesNotMatch(src,/SUPABASE_SERVICE_ROLE_KEY|auth\.admin/);assert.match(a,/\.eq\('farm_id',farmId\)/);assert.doesNotMatch(a,/\.insert\(|\.update\(|\.delete\(/);
 assert.match(src,/question:redactQuestion\(question\)/);
 assert.match(ui,/key=\{user\.id\+': '\.trim\(\)\+farm\.id\}|key=\{user\.id\+':'\+farm\.id\}/);
 assert.match(ui,/initialDraft=\{draft\}/);
});

test('health summary retains 90-day recorded diagnosis patterns, withdrawal and overdue review',async()=>{
 const db=dbOf({animals:[animal],health_events:[row('h',{animal_id:'a',status:'Active',event_type:'Clinical review',animals:{tag:'A104',name:'Daisy'}})],animal_withdrawal_periods:[row('w',{animal_id:'a',withdrawal_type:'MILK',starts_on:'2026-12-23',ends_on:'2026-12-26',animals:{tag:'A104'}})],animal_health_followups:[row('f',{animal_id:'a',status:'PENDING',due_date:'2026-12-24',followup_type:'REVIEW',animals:{tag:'A104'}})],animal_diagnoses:[row('d1',{animal_id:'a',diagnosis:'Recorded mastitis',diagnosed_at:'2026-12-23T08:00:00Z',animals:{tag:'A104'}}),row('d2',{animal_id:'a',diagnosis:'Recorded mastitis',diagnosed_at:'2026-12-24T08:00:00Z',animals:{tag:'A104'}})]});
 const r=await answer(db,'farm-a',farm,make('health','last90'),true,true,now);
 assert.equal(r.metrics.find(m=>m.label==='Recorded diagnoses').value,'2');
 assert.equal(r.metrics.find(m=>m.label==='Repeated diagnosis records').value,'1');
 assert.equal(r.metrics.find(m=>m.label==='Animals in withdrawal').value,'1');
 assert.equal(r.metrics.find(m=>m.label==='Overdue vet follow-ups').value,'1');
 assert.match(r.caveat,/not a veterinary diagnosis/);
 assert.match(r.caveat,/Review repeated cases, overdue follow-ups and withdrawal restrictions with your appointed veterinarian/);
});


test('AI feature controls require confirmed availability in the navigation and the direct page',()=>{
 const ui=readFileSync(new URL('../../app/app/ai/page.tsx',import.meta.url),'utf8');
 const shell=readFileSync(new URL('../../app/app/app-shell.tsx',import.meta.url),'utf8');
 const hook=readFileSync(new URL('../../lib/feature-availability.ts',import.meta.url),'utf8');
 const guard=readFileSync(new URL('../../supabase/migrations/20261225072956_farmer_assistant_request_guard.sql',import.meta.url),'utf8');
 assert.match(ui,/useFeatureAvailability\('ai_assistant', true\)/);
 assert.match(shell,/useFeatureAvailability\('ai_assistant', true\)/);
 assert.match(ui,/if\(!available\)return <EmptyState/);
 assert.match(hook,/useState\(!requireConfirmed\)/);
 assert.match(hook,/if \(error\) \{ if \(requireConfirmed\) setAvailable\(false\)/);
 assert.match(hook,/data\?\.availability === 'enabled' \|\| \(!requireConfirmed && !data\)/);
 assert.match(guard,/public\.consume_org_entitlement\(org,'ai_assistant',1\)/);
});
