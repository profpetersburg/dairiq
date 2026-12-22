import assert from 'node:assert/strict';
import test from 'node:test';
import { bindStaffInvitation, invitationForSession, isExistingSignup } from '../../lib/staff-invitation-flow.ts';
const code='a'.repeat(64);
test('existing account signup response directs staff to sign-in',()=>{
 assert.equal(isExistingSignup('user_already_exists'),true);
 assert.equal(isExistingSignup('email_exists'),true);
 assert.equal(isExistingSignup(undefined,0),true);
 assert.equal(isExistingSignup(undefined,1),false);
 assert.equal(isExistingSignup('weak_password'),false);
});
test('carry invitation only for exact verified email and same session',()=>{
 const binding=bindStaffInvitation('user:session','qa@example.invalid','QA@example.invalid',code);
 assert.equal(invitationForSession(binding,'user:session'),code);
 assert.equal(invitationForSession(binding,'other:session'),null);
 assert.equal(invitationForSession(binding,'user:new-session'),null);
 assert.equal(invitationForSession(binding,null),null);
 assert.equal(bindStaffInvitation(null,'qa@example.invalid','qa@example.invalid',code),null);
 assert.equal(bindStaffInvitation('user:session','other@example.invalid','qa@example.invalid',code),null);
 assert.equal(bindStaffInvitation('user:session','qa@example.invalid','qa@example.invalid','invalid'),null);
});
