import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('individual vet animal record is scoped to accepted farm relationships', async () => {
  const page = await readFile(new URL('../../app/app/vet/animals/[animalId]/page.tsx', import.meta.url), 'utf8');
  assert.match(page, /fetchMyVetFarms\(user\.id\)/);
  assert.match(page, /relationship\.status === 'ACCEPTED'/);
  assert.match(page, /relationship\.farm_id === animalRow\.farm_id/);
  assert.match(page, /\.eq\('farm_id', farmId\)\.eq\('animal_id', animalId\)/);
  assert.match(page, /Animal not found or you do not have permission to view it/);
});

test('individual vet animal record reads all clinical categories and schedules a linked consultation', async () => {
  const page = await readFile(new URL('../../app/app/vet/animals/[animalId]/page.tsx', import.meta.url), 'utf8');
  for (const table of [
    'health_events', 'vet_consultations', 'animal_diagnoses', 'animal_treatments',
    'animal_vaccinations', 'animal_procedures', 'animal_lab_results',
    'animal_health_followups', 'animal_withdrawal_periods', 'treatment_administrations',
  ]) assert.ok(page.includes(`from('${table}')`), `missing ${table} clinical history`);
  assert.match(page, /createConsultation\(/);
  assert.match(page, /animal_id: animal\.id/);
  assert.match(page, /router\.push\('\/app\/vet'\)/);
});

test('vet herd register links animal tags to their individual clinical records', async () => {
  const page = await readFile(new URL('../../app/app/vet/page.tsx', import.meta.url), 'utf8');
  assert.match(page, /\/app\/vet\/animals\/\$\{animal\.id\}/);
});
