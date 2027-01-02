import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { milkDailyPeriods, milkMonthlyPeriods, aggregateMilkTrend, milkTrendSummary, milkTrendAxis, attributeMilk, lactatingMilkMetrics } from '../../lib/milk-trend.ts';
import { calendarDays } from '../../lib/farm-date.ts';

const today='2027-01-01', days=calendarDays(today,7);
const points=aggregateMilkTrend(milkDailyPeriods(days,today,'7d','en'),[
 {date:'2026-12-28',litres:3.1},{date:'2026-12-28',litres:'4.2'},
 {date:'2026-12-29',litres:0},{date:'2027-01-01',litres:8.4},
 {date:'2027-01-02',litres:99},
]);
test('farm-local seven days retain exact daily totals and distinguish missing versus recorded zero',()=>{
 assert.equal(points.length,7);
 assert.equal(points.find(p=>p.key==='2026-12-28').litres,7.3);
 assert.equal(points.find(p=>p.key==='2026-12-29').hasRecords,true);
 assert.equal(points.find(p=>p.key==='2026-12-30').hasRecords,false);
 assert.equal(points.at(-1).isCurrent,true);
 const sum=milkTrendSummary(points);
 assert.ok(Math.abs(sum.total-15.7)<1e-8);
 assert.ok(Math.abs(sum.average-15.7/3)<1e-8);
 assert.equal(sum.peak.key,today);
});
test('30-day and six-month range preserve three-day and month totals across year and leap month',()=>{
 const long=milkDailyPeriods(calendarDays(today,30),today,'30d','en');
 assert.equal(long.length,10);
 assert.equal(long.at(-1).end,today);
 const p=aggregateMilkTrend(long,[{date:today,litres:5},{date:long.at(-1).start,litres:3}]);
 assert.equal(p.at(-1).litres,8);
 const monthly=milkMonthlyPeriods(['2024-02','2024-03'],'2024-03-01','en');
 assert.equal(monthly[0].end,'2024-02-29');
 assert.equal(monthly[1].end,'2024-03-01');
 assert.equal(monthly[1].isCurrent,true);
 assert.equal(milkTrendAxis(31),50);
 assert.equal(milkTrendAxis(0),1);
 assert.ok(milkTrendAxis(0.3)>=0.3);
});
function load(path,aliases={}){
 const code=ts.transpileModule(readFileSync(new URL('../../'+path,import.meta.url),'utf8'),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}
 }).outputText;
 const module={exports:{}}, actualRequire=createRequire(import.meta.url);
 runInNewContext(code,{module,exports:module.exports,require:name=>aliases[name]??actualRequire(name)});
 return module.exports;
}
const helper=load('lib/milk-trend.ts');
const {MilkProductionTrend}=load('components/app/milk-production-trend.tsx',{'@/lib/milk-trend':helper});
const {milkMessages}=load('lib/i18n/pages/milk.ts');
const render=(p=points,locale='en',range='7d')=>renderToStaticMarkup(React.createElement(MilkProductionTrend,{points:p,locale,range,t:key=>key==='common.today'?(locale==='sw'?'Leo':'Today'):milkMessages[locale][key]}));
test('mobile-friendly chart gives touch/keyboard targets, today and exact values, no invented positive bar',()=>{
 const html=render();
 assert.equal((html.match(/<button/g)||[]).length,7);
 assert.equal((html.match(/aria-pressed="true"/g)||[]).length,1);
 assert.match(html,/8\.4 L/);
 assert.match(html,/15\.7 L/);
 assert.match(html,/5\.2 L/);
 assert.match(html,/No record/);
 assert.match(html,/Tap a bar for exact litres/);
 assert.equal((html.match(/<rect /g)||[]).length,2);
 assert.match(html,/<rect x="14" y="[^"]+" width="72" height="[1-9]/);
 assert.doesNotMatch(html,/style="height:/);
 assert.match(html,/grid-cols-7/);
 assert.match(render(points,'sw'),/Jumla ya maziwa yaliyorekodiwa/);
});
test('empty range says no records rather than displaying fictitious zeros',()=>{
 const html=render(aggregateMilkTrend(milkDailyPeriods(days,today,'7d','en'),[]));
 assert.match(html,/No milk records in this period/);
 assert.doesNotMatch(html,/<button/);
});
test('milk route retains scoped farm/cow lookup, calendar boundaries, revision updates and stale-result guard',()=>{
 const s=readFileSync(new URL('../../app/app/milk/page.tsx',import.meta.url),'utf8');
 assert.match(s,/calendarDays\(today, 7\)/);
 assert.match(s,/calendarDays\(today, 30\)/);
 assert.match(s,/\.eq\('farm_id',farmId\)/);
 assert.match(s,/attributeMilk\(data, animals\)\.filter\(r=>r\.attributedAnimalId===selectedCow\)/);
 assert.match(s,/\.gte\('date',start\)\.lte\('date',end\)/);
 assert.match(s,/if \(cancelled\) return;/);
 assert.match(s,/<MilkProductionTrend/);
});

const cow={id:'cow',status:'Lactating'}, dry={id:'dry',status:'Dry'}, pregnant={id:'pregnant',status:'Pregnant'};
const row=(date,session,animal_id,litres)=>({date,session,animal_id,litres});
const recent=[
 row('2026-12-31','Morning',null,10),
 row(today,'Morning','cow',10),
 row(today,'Afternoon',null,15),
];
test('single lactating cow with separate bulk and named sessions: exact herd average and estimated ranking',()=>{
 const metrics=lactatingMilkMetrics(recent,[cow,dry,pregnant],today);
 assert.equal(metrics.average,25);
 assert.deepEqual(metrics.producers,[{id:'cow',litres:35,inferred:true}]);
 assert.equal(metrics.unallocatedBulk,false);
 const named=attributeMilk(recent,[cow,dry,pregnant]).filter(r=>r.attributedAnimalId==='cow');
 assert.equal(named.reduce((s,r)=>s+Number(r.litres),0),35);
 assert.equal(lactatingMilkMetrics(recent,[cow], '2027-01-02').average,null);
 assert.equal(lactatingMilkMetrics(recent,[cow], '2027-01-02').producers[0].litres,35);
});
test('multiple lactating cows: herd average uses the count of lactating cows, never invents individual shares',()=>{
 const animals=[cow,{id:'second',status:'Lactating'},dry,pregnant];
 const metrics=lactatingMilkMetrics([...recent,row(today,'Evening','second',8),row(today,'Evening','dry',3)],animals,today);
 assert.equal(metrics.average,33/2);
 assert.deepEqual(metrics.producers,[{id:'cow',litres:10,inferred:false},{id:'second',litres:8,inferred:false}]);
 assert.equal(metrics.unallocatedBulk,true);
});
test('ambiguous overlapping sessions, other recorded producers, or sick cows never get attributed bulk',()=>{
 const overlap=[row(today,'Morning',null,20),row(today,'Morning','cow',10)];
 assert.equal(lactatingMilkMetrics(overlap,[cow],today).producers[0].litres,10);
 assert.equal(lactatingMilkMetrics(overlap,[cow],today).unallocatedBulk,true);
 assert.equal(attributeMilk([...recent,row(today,'Evening','dry',5)],[cow,dry]).at(-2).inferred,false);
 assert.equal(attributeMilk(recent,[cow,{id:'sick',status:'Sick'}]).some(r=>r.inferred),false);
 assert.equal(lactatingMilkMetrics(recent,[dry],today).average,null);
});

test('sole-cow bulk inference requires a completed paginated herd lookup',()=>{
 const s=readFileSync(new URL('../../app/app/milk/page.tsx',import.meta.url),'utf8');
 assert.match(s,/async function fetchMilkAnimals/);
 assert.match(s,/\.order\('tag'\)\.order\('id'\)\.range\(offset,offset\+499\)/);
 assert.match(s,/fetchMilkAnimals\(farm.id\)/);
 assert.match(s,/setAnimals\(herd\)/);
});
