import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { milkDailyPeriods, milkMonthlyPeriods, aggregateMilkTrend, milkTrendSummary, milkTrendAxis } from '../../lib/milk-trend.ts';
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
 assert.ok(Math.abs(sum.average-15.7/7)<1e-8);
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
 assert.match(html,/2\.2 L/);
 assert.match(html,/No record/);
 assert.match(html,/Tap a bar for exact litres/);
 assert.equal((html.match(/style="height:/g)||[]).length,2);
 assert.match(html,/repeat\(7, minmax\(0, 1fr\)\)/);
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
 assert.match(s,/\.eq\('farm_id', farmId\)/);
 assert.match(s,/if \(selectedCow !== 'all'\) query = query\.eq\('animal_id', selectedCow\)/);
 assert.match(s,/\.gte\('date', periods\[0\]\.start\)\.lte\('date', today\)/);
 assert.match(s,/if \(cancelled\) return;/);
 assert.match(s,/<MilkProductionTrend/);
});
