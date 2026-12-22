import assert from 'node:assert/strict';
import test from 'node:test';
import { isCorporateStaffEmail, parseAccountWorkspace } from '../../lib/account-workspace.ts';

test('corporate email domain uses an exact, case-insensitive match', () => {
  for (const email of ['person@dairiq.com',' Staff@DAIRIQ.COM ']) assert.equal(isCorporateStaffEmail(email), true);
  for (const email of ['person@dairq.com','person@dairiq.com.example','person@sub.dairiq.com','person@notdairiq.com','a@b@dairiq.com','@dairiq.com',undefined,null]) assert.equal(isCorporateStaffEmail(email), false);
});
test('unexpected authorization responses never resolve to the public workspace', () => {
  for (const type of ['public','staff','sign_in']) assert.equal(parseAccountWorkspace(type),type);
  for (const type of [null,undefined,false,{},'ready','admin']) assert.equal(parseAccountWorkspace(type),null);
});
