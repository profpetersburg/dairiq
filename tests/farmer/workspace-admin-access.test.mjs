import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadPlatformAdminAccess, classifyWorkspaceLookupFailure } from '../../lib/workspace-lookup.ts';

const ok = (data) => ({ data, error: null });

test('ordinary farmer and partner accounts do not request platform permissions', async () => {
  let calls = 0;
  assert.deepEqual(await loadPlatformAdminAccess(false, async () => { calls++; throw Error('unexpected'); }),
    { marketplace: false, insurance: false });
  assert.equal(calls, 0);
});

test('roles are independently resolved by caller-scoped RPCs, without table access or passed user IDs', async () => {
  for (const [marketplace, insurance] of [[true,true],[true,false],[false,true],[false,false]]) {
    const calls = [];
    const actual = await loadPlatformAdminAccess(true, async (...args) => {
      calls.push(args);
      return ok(args[0] === 'is_marketplace_admin' ? marketplace : insurance);
    });
    assert.deepEqual(actual, { marketplace, insurance });
    assert.deepEqual(calls, [['is_marketplace_admin'], ['is_insurance_admin']]);
  }
});

test('a failed or expired role lookup stays fail-closed and uses the existing error classifier', async () => {
  for (const [failingRole, failure, classification] of [
    ['is_marketplace_admin', { code: '42501', message: 'permission denied' }, 'lookup'],
    ['is_insurance_admin', { code: 'PGRST301', message: 'JWT expired' }, 'session'],
  ]) {
    await assert.rejects(loadPlatformAdminAccess(true, async (name) =>
      name === failingRole ? { data: null, error: failure } : ok(true)),
      (error) => error === failure && classifyWorkspaceLookupFailure(error) === classification);
  }
  for (const malformed of [null, 'true', 1, {}]) {
    await assert.rejects(loadPlatformAdminAccess(true, async () => ok(malformed)), /Invalid workspace permission response/);
  }
});

test('workspace bootstrap uses the secure lookup and rejects stale results', () => {
  const source = readFileSync(new URL('../../lib/farm-context.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /\.from\(['"]platform_admin_grants['"]\)/);
  assert.match(source, /loadPlatformAdminAccess\(Boolean\(platformUser\), \(name\) => supabase\.rpc\(name\)\)/);
  assert.match(source, /const adminAccess = await loadPlatformAdminAccess[^\n]*\n\s*if \(request !== workspaceRequest\.current\) return;/);
  assert.match(source, /setWorkspaceError\(classifyWorkspaceLookupFailure\(error\)\)/);
});
