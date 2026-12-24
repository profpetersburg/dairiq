import test from 'node:test';
import assert from 'node:assert/strict';
import { staffPasskeyEnabled,staffPasskeyStageProject,staffPasskeyStageOrigin,staffPasskeyWorkspaceEligible,verifiedStaffPasskeyManagement,staffMobileDevice } from '../../lib/staff-passkey-policy.ts';
import { readFileSync } from 'node:fs';

test('experimental passkey UI is opt-in only on the exact staging project, relying party and supported secure browser',()=>{
  assert.equal(staffPasskeyEnabled(staffPasskeyStageProject,'true',staffPasskeyStageOrigin,true,true),true);
  assert.equal(staffPasskeyEnabled(staffPasskeyStageProject,undefined,staffPasskeyStageOrigin,true,true),false);
  assert.equal(staffPasskeyEnabled('https://jnfnoaiacssshqjvzuag.supabase.co','true','https://dairiq.com',true,true),false);
  assert.equal(staffPasskeyEnabled(staffPasskeyStageProject,'true','https://dairiq.com',true,true),false);
  assert.equal(staffPasskeyEnabled(staffPasskeyStageProject,'true',staffPasskeyStageOrigin,false,true),false);
  assert.equal(staffPasskeyEnabled(staffPasskeyStageProject,'true',staffPasskeyStageOrigin,true,false),false);
});

test('only an actual active staff account can adopt the provider-issued session, and AAL1 still requires the normal verifier',()=>{
  assert.equal(staffPasskeyWorkspaceEligible('staff',{status:'mfa_required'}),true);
  assert.equal(staffPasskeyWorkspaceEligible('staff',{status:'ready'}),true);
  for(const status of ['sign_in','not_authorized','reauthenticate',null])assert.equal(staffPasskeyWorkspaceEligible('staff',{status}),false);
  for(const account of ['public','sign_in',null])assert.equal(staffPasskeyWorkspaceEligible(account,{status:'ready'}),false);
  assert.equal(verifiedStaffPasskeyManagement({status:'mfa_required',staff:{staffCode:'DQ-TEST'}},'DQ-TEST'),false);
  assert.equal(verifiedStaffPasskeyManagement({status:'ready',staff:{staffCode:'DQ-OTHER'}},'DQ-TEST'),false);
  assert.equal(verifiedStaffPasskeyManagement({status:'ready',staff:{staffCode:'DQ-TEST'}},'DQ-TEST'),true);
});

test('passkey pilot uses isolated SDK and existing global Auth/session gate, not a custom MFA token',()=>{
  const code=readFileSync(new URL('../../lib/staff-passkeys.ts',import.meta.url),'utf8');
  const ui=readFileSync(new URL('../../app/staff/login/staff-sign-in.tsx',import.meta.url),'utf8');
  assert.match(code,/persistSession:false,autoRefreshToken:false,detectSessionInUrl:false/);
  assert.match(code,/staffPasskeyWorkspaceEligible\(account,staff\)/);
  assert.match(code,/supabase\.auth\.setSession\(\{access_token:session\.access_token,refresh_token:session\.refresh_token\}\)/);
  assert.match(ui,/await signInWithStaffPasskey/);
  assert.match(ui,/Complete the authenticator challenge if prompted/);
  assert.match(ui,/gate\.status === 'mfa_required'/);
});

test('passkey setup and passwordless sign-in are mobile only; tablet desktop UA supported',()=>{
 assert.equal(staffMobileDevice('Mozilla iPhone','iPhone',5),true);
 assert.equal(staffMobileDevice('Mozilla Android','Linux',5),true);
 assert.equal(staffMobileDevice('Mozilla Macintosh','MacIntel',5),true);
 assert.equal(staffMobileDevice('Mozilla Macintosh','MacIntel',0),false);
 assert.equal(staffMobileDevice('Mozilla Windows','Win32',10),false);
 assert.equal(staffMobileDevice('Mozilla Linux','Linux',0),false);
});
test('optional mobile setup appears only inside verified staff workspace and revocation remains in Account',()=>{
 const code=readFileSync(new URL('../../lib/staff-passkeys.ts',import.meta.url),'utf8');
 const ui=readFileSync(new URL('../../app/staff/login/staff-sign-in.tsx',import.meta.url),'utf8');
 const setup=readFileSync(new URL('../../components/staff/mobile-passkey-setup.tsx',import.meta.url),'utf8');
 const settings=readFileSync(new URL('../../components/staff/passkey-settings.tsx',import.meta.url),'utf8');
 assert.match(code,/isUserVerifyingPlatformAuthenticatorAvailable/);
 assert.match(code,/if\(!await mobileStaffPasskeyAvailable\(\)\)throw/);
 assert.match(ui,/StaffMobilePasskeySetup key=\{staff.staffCode\}/);
 assert.match(ui,/gate.status === 'ready' \? <StaffWorkspace/);
 assert.match(setup,/existing.length===0/);
 assert.match(setup,/Not now/);
 assert.match(settings,/deleteMyStaffPasskey/);
 assert.match(settings,/Mobile biometric sign-in/);
});
