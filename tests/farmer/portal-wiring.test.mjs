import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (path) => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');

test('dashboard uses the existing form directly, and refreshes after save', () => {
  const dashboard = read('app/app/dashboard/page.tsx');
  const milk = read('app/app/milk/page.tsx');
  const form = read('components/app/add-milk-dialog.tsx');
  assert.match(dashboard, /<DialogTrigger asChild>/);
  assert.match(dashboard, /<AddMilkDialog[^\n]+onAdded=\{\(\) => \{ setMilkOpen\(false\); void refresh\(\);/);
  assert.match(milk, /<AddMilkDialog/);
  assert.match(form, /validateMilk\(\{ farmId, animalId, date, session, litres, timezone \}\)/);
  assert.match(form, /useState\(\(\) => initialDraft\?\.date \|\| farmDateKey\(new Date\(\), timezone\)\)/);
  assert.ok(dashboard.indexOf('dashboard.alertsAttention') < dashboard.indexOf('<FarmPerformanceScore'));
  assert.ok(dashboard.indexOf('dashboard.feedStock') < dashboard.indexOf('<FarmPerformanceScore'));
});

test('dashboard queries use the farm day and bounded reporting windows', () => {
  const hook = read('lib/use-dashboard-data.ts');
  assert.match(hook, /useFarmToday\(farm\?\.timezone\)/);
  assert.match(hook, /gte\('date', weekAgo\)\.lte\('date', today\)/);
  assert.match(hook, /gte\('date', fromMonth\)\.lte\('date', today\)/);
  assert.match(hook, /eq\('date', today\)/);
  assert.match(read('components/app/farm-telemetry-panel.tsx'), /point.date === data.today/);
});

test('ration overview is preview-only and links to actual transactions', () => {
  const food = read('app/app/food/page.tsx');
  assert.match(food, /currency=\{cur\} revision=\{rationRevision\} previewOnly/);
  assert.match(food, /if \(previewOnly\) return groupCards;/);
  assert.match(food, /!previewOnly && \(\s*<Select/);
  assert.match(food, /Actual stock deductions/);
  assert.match(food, /setTab\('transactions'\)/);
  assert.match(food, /\['Lactating', 'Dry', 'In-calf', 'Heifer', 'Calf', 'Bull'\]/);
});
