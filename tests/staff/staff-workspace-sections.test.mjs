import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { staffWorkspaceSections, adminStaffSections } from '../../lib/staff-workspace-sections.ts';

const roles = ['sales_agent','sales_manager','regional_manager','finance','operations','support','super_admin'];
const expected = {
  sales_agent: ['performance','targets','crm','referrals','earnings','account'],
  sales_manager: ['team','performance','targets','crm','referrals','earnings','account'],
  regional_manager: ['team','performance','targets','crm','referrals','earnings','account'],
  finance: ['finance','performance','targets','referrals','earnings','account'],
  operations: ['operations','performance','targets','referrals','earnings','account'],
  support: ['support','performance','targets','referrals','earnings','account'],
  super_admin: ['performance','targets','referrals','earnings','account'],
};
test('every role has one role-appropriate entry for each available module, with its primary work first', () => {
  for (const role of roles) {
    const entries = staffWorkspaceSections(role, true);
    assert.deepEqual(entries.map(x=>x.id), expected[role]);
    assert.equal(new Set(entries.map(x=>x.id)).size, entries.length);
    assert.deepEqual(staffWorkspaceSections(role,false).map(x=>x.id),expected[role].filter(id=>id!=='referrals'));
  }
  assert.deepEqual(adminStaffSections.map(x=>x.id),['directory','performance','targets','crm','operations','support','rules','settings']);
  assert.equal(new Set(adminStaffSections.map(x=>x.id)).size,adminStaffSections.length);
});
const read = path => readFileSync(new URL('../../'+path,import.meta.url),'utf8');
const instances = (source, component) => [...source.matchAll(new RegExp('<'+component+'(?=\\s|/|>)','g'))].length;
test('workspace modules have exactly one mount point and remain behind the ready access gate', () => {
  const staff=read('app/staff/login/staff-sign-in.tsx');
  const admin=read('app/app/platform/staff/page.tsx');
  for (const component of ['StaffOperationsWorkspace','StaffSupportWorkspace','StaffCRM','StaffTeamReport','StaffSalesPerformance','StaffSalesTargets','StaffReferralShare','StaffPayoutProfiles','StaffPasskeySettings','StaffPayoutProfileReview','FinancePayoutQueue','CommissionLedger','CommissionPreview']) assert.equal(instances(staff,component),1,component);
  for (const component of ['StaffOperationsWorkspace','StaffSupportEscalations','StaffCRM','StaffSalesPerformance','StaffSalesTargets','CommissionRuleEditor','StaffTeamAssignment','StaffReferralShare','StaffPayoutProfileReview','CommissionLedger','CommissionPreview']) assert.equal(instances(admin,component),1,component);
  assert.match(staff,/gate\.status === 'ready' \? <StaffWorkspace/);
  assert.match(staff,/active === 'finance' && staff\.workspaceRole === 'finance'/);
  assert.match(staff,/active === 'operations' && staff\.workspaceRole === 'operations'/);
  assert.match(staff,/active === 'support' && staff\.workspaceRole === 'support'/);
  assert.match(admin,/gate === 'ready' && data && <>/);
  assert.match(admin,/section === 'settings' && <form/);
  assert.match(admin,/setInvitation\(null\); setReplaceStaff\(null\); setEditingTeam\(null\); setReferralShareId\(null\); setReview\(null\); setConfirmStaff\(null\)/);
});
test('CRM and operations have a single stage/status control and one registration sharing action',()=>{
  const crm=read('components/staff/crm.tsx');
  const ops=read('components/staff/operations-workspace.tsx');
  assert.equal(instances(crm,'StaffReferralShare'),1);
  assert.doesNotMatch(crm,/Copy signup link|aria-label="Filter stage"|Follow-ups due only|Close QR/);
  assert.match(crm,/Signup link & QR/);
  assert.match(crm,/All stages/);
  assert.doesNotMatch(ops,/aria-label="Triage status"/);
  assert.match(ops,/All review states/);
});
