import assert from 'node:assert/strict';
import test from 'node:test';
import { staffSessionIdentity } from '../../lib/staff-session-identity.ts';

const session = (user, id, version = 1) => ({
  user: { id: user },
  access_token: `header.${Buffer.from(JSON.stringify({ session_id: id, version })).toString('base64url')}.signature`,
});

test('refreshing a token does not reset an in-progress authenticator setup', () => {
  assert.equal(staffSessionIdentity(session('staff', 'original')), staffSessionIdentity(session('staff', 'original', 2)));
});

test('switching account, switching session, and signing out all invalidate staff state', () => {
  const original = staffSessionIdentity(session('staff', 'original'));
  assert.notEqual(original, staffSessionIdentity(session('other', 'original')));
  assert.notEqual(original, staffSessionIdentity(session('staff', 'new')));
  assert.notEqual(original, staffSessionIdentity(null));
});

test('an unexpected token format cannot preserve another token’s cached UI state', () => {
  const unknown = { user: { id: 'staff' }, access_token: 'unexpected' };
  assert.notEqual(staffSessionIdentity(unknown), staffSessionIdentity({ ...unknown, access_token: 'replacement' }));
});
