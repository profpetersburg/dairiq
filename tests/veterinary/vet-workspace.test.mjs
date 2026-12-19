import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = async (path) => readFile(new URL('../../' + path, import.meta.url), 'utf8');
// Use native TS support where available; keep the existing Node 20 test:vet runner compatible.
const workspaceRules = await import('../../lib/vet-workspace.ts').catch(async (error) => {
  if (error.code !== 'ERR_UNKNOWN_FILE_EXTENSION') throw error;
  const ts = (await import('typescript')).default;
  const { outputText } = ts.transpileModule(await source('lib/vet-workspace.ts'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  });
  return import('data:text/javascript;base64,' + Buffer.from(outputText).toString('base64'));
});
const { vetLandingRedirect, conversationLabel, conversationMatches, appointmentActions, localAppointmentInput } = workspaceRules;

test('vet-only landing routes correctly without changing farmer or MFA routing', () => {
  assert.equal(vetLandingRedirect('/app/dashboard', true, false), '/app/vet');
  assert.equal(vetLandingRedirect('/app/dashboard', true, true), '/app/vet/onboarding');
  assert.equal(vetLandingRedirect('/app/dashboard', false, false), null);
  for (const path of ['/app/vet', '/app/vet/onboarding', '/app/settings', '/app/verify-2fa']) {
    assert.equal(vetLandingRedirect(path, true, true), null);
  }
});

test('app shell stops rendering the farmer page while a vet redirect is pending', async () => {
  const shell = await source('app/app/app-shell.tsx');
  assert.match(shell, /!loading && !farmLoading && !workspaceError && twoFactorChecked/);
  assert.match(shell, /if \(vetRedirect\) router\.replace\(vetRedirect\)/);
  assert.match(shell, /if \(loading \|\| \(user && !twoFactorChecked\) \|\| \(user && farmLoading\) \|\| vetRedirect\)/);
});

test('conversation title and search use the same authorised name and fallback', () => {
  const thread = { id: 'abc123def', farms: { name: 'test Farm 2' }, veterinarian_profiles: { full_name: 'Dr Test' }, subject: 'Herd check', animals: { tag: 'TAG-1', name: 'Cow' } };
  assert.equal(conversationLabel(thread, 'VET', 'Farm conversation'), 'test Farm 2');
  assert.equal(conversationLabel(thread, 'FARM', 'Veterinary conversation'), 'Dr Test');
  for (const term of [' FARM 2 ', 'herd check', 'tag-1']) assert.equal(conversationMatches(thread, 'VET', 'Farm conversation', term), true);
  assert.equal(conversationMatches(thread, 'VET', 'Farm conversation', 'Dr Test'), false);
  assert.equal(conversationLabel({ ...thread, farms: null }, 'VET', 'Farm conversation'), 'Herd check');
  const missing = { id: 'abc123def', farms: null, subject: null };
  assert.equal(conversationLabel(missing, 'VET', 'Farm conversation'), 'Farm conversation · abc123');
  assert.equal(conversationMatches(missing, 'VET', 'Farm conversation', 'abc123'), true);
});

test('vet scoped conversation query remains assigned-user filtered; newest messages are fetched', async () => {
  const chat = await source('lib/vet-chat.ts');
  assert.match(chat, /query\.eq\('veterinarian_user_id', userId\)/);
  assert.match(chat, /fetchVetFarmLabels\(Array\.from\(new Set\(conversations\.map/);
  assert.match(chat, /order\('created_at', \{ ascending: false \}\)[\s\S]*?\.reverse\(\)/);
  const workspace = await source('app/app/vet/page.tsx');
  assert.ok(workspace.indexOf('id="vet-requests"') < workspace.indexOf('id="vet-farms"'));
  assert.match(workspace, /<VetMessagesSection role="VET" \/>/);
  assert.doesNotMatch(workspace, /t\('vet\.chat\.title'\)/);
});

test('scheduled and confirmed appointments expose permitted next actions only', () => {
  assert.deepEqual(appointmentActions('SCHEDULED'), ['confirm', 'reschedule', 'cancel']);
  assert.deepEqual(appointmentActions('CONFIRMED'), ['reschedule', 'cancel']);
  for (const status of ['IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'NO_SHOW']) assert.deepEqual(appointmentActions(status), []);
  const original = '2027-01-02T09:15:00.000Z';
  assert.equal(new Date(localAppointmentInput(original)).toISOString(), original);
  assert.equal(localAppointmentInput('invalid'), '');
});

test('appointment changes preserve authorisation, require the snapshot and isolate a notification failure', async () => {
  const migration = await source('supabase/migrations/20261218232538_vet_appointment_actions.sql');
  assert.match(migration, /SECURITY INVOKER/);
  assert.match(migration, /verification_status = 'APPROVED'/);
  assert.match(migration, /veterinarian_user_id = v_actor[\s\S]*?FOR UPDATE/);
  assert.match(migration, /vet_has_farm_access\(v_booking.farm_id, v_actor\)/);
  assert.match(migration, /IS DISTINCT FROM p_expected_status[\s\S]*?IS DISTINCT FROM p_expected_scheduled_at/);
  assert.match(migration, /UPDATE public.vet_appointments[\s\S]*?BEGIN\s+PERFORM public.raise_vet_alert[\s\S]*?EXCEPTION WHEN OTHERS THEN\s+v_notification_queued := false/);
  assert.equal((migration.match(/PERFORM public\.raise_vet_alert/g) || []).length, 1);
  assert.match(migration, /tg_op = 'UPDATE' AND auth.uid\(\) = new.veterinarian_user_id THEN RETURN new/);
  const page = await source('app/app/vet/page.tsx');
  assert.match(page, /onChanged\(\{ id: changed.id, status: changed.status, scheduled_at: changed.scheduled_at \}\)/);
  assert.match(page, /if \(!changed.notification_queued\) toast.warning/);
});
