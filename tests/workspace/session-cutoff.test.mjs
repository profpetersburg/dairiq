import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { requireWorkspaceLookup, classifyWorkspaceLookupFailure } from '../../lib/workspace-lookup.ts';

const read = (path) => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');

test('successful lookup can identify a profile or confirm it is absent', () => {
  assert.deepEqual(requireWorkspaceLookup({ data: { id: 'supplier-profile' }, error: null }), { id: 'supplier-profile' });
  assert.equal(requireWorkspaceLookup({ data: null, error: null }), null);
});

test('expired-session error is not a missing supplier or driver profile', () => {
  const error = { message: 'Your session has expired. Please sign in again.', code: '42501' };
  assert.throws(() => requireWorkspaceLookup({ data: null, error }), (thrown) => thrown === error);
  assert.equal(classifyWorkspaceLookupFailure(error), 'session');
  assert.equal(classifyWorkspaceLookupFailure({ message: 'Your working-day session has expired.' }), 'session');
  assert.equal(classifyWorkspaceLookupFailure({ code: 'PGRST301' }), 'session');
});

test('a transient API or access failure asks to retry, never routes as unregistered', () => {
  for (const error of [{ message: 'Failed to fetch' }, { code: '42501', message: 'permission denied' }]) {
    assert.throws(() => requireWorkspaceLookup({ data: null, error }), (thrown) => thrown === error);
    assert.equal(classifyWorkspaceLookupFailure(error), 'lookup');
  }
});

test('the app shell gates failed workspace detection before rendering portal children', () => {
  const farm = read('lib/farm-context.tsx');
  const shell = read('app/app/app-shell.tsx');
  for (const table of ['suppliers', 'delivery_drivers', 'veterinarian_profiles', 'farm_memberships', 'farms']) {
    assert.ok(farm.includes("checked(await supabase\n") && farm.includes(".from('" + table + "')"));
  }
  assert.match(farm, /setWorkspaceError\(classifyWorkspaceLookupFailure\(error\)\)/);
  assert.match(shell, /if \(workspaceError && pathname !== '\/app\/verify-2fa'\)/);
  assert.match(shell, /farmLoading \|\| workspaceError \|\| !isDriverOnlyAccount/);
});

test('migration retires only the time-based cutoff and preserves the real-session and role guards', () => {
  const sql = read('supabase/migrations/20261218231229_retire_fixed_work_session_cutoff.sql').replace(/--[^\n]*/g, '');
  assert.doesNotMatch(sql, /clock_timestamp|v_cutoff|daily_session_expiry_time|AT TIME ZONE/i);
  assert.match(sql, /FROM public\.suppliers/);
  assert.match(sql, /FROM public\.delivery_drivers/);
  assert.match(sql, /FROM auth\.sessions s\s+WHERE s\.id = v_session_id AND s\.user_id = v_user_id/);
  assert.match(sql, /'applies', true, 'active', false/);
  assert.match(sql, /RAISE insufficient_privilege/);
  assert.match(sql, /get_daily_work_session_status\(\)/);
});
