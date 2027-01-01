import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const source = path => readFile(new URL('../../'+path, import.meta.url), 'utf8');
const ts = (await import('typescript')).default;
const { outputText } = ts.transpileModule(await source('lib/driver-workspace.ts'), {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}});
const {isDedicatedDriverWorkspace,driverLandingRedirect,driverTourEligible}=await import('data:text/javascript;base64,'+Buffer.from(outputText).toString('base64'));
const defaults={activeDriver:false,hasDriverProfile:false,driverIntent:false,driverPath:false,hasOtherWorkspace:false,isPlatformAdmin:false};
test('driver signup intent, direct entry and all existing applicant states use dedicated UX',()=>{
  for(const x of [{driverIntent:true},{driverPath:true},{hasDriverProfile:true},{activeDriver:true}]) assert.equal(isDedicatedDriverWorkspace({...defaults,...x}),true);
  for(const x of [{},{driverIntent:true,hasOtherWorkspace:true},{driverPath:true,hasOtherWorkspace:true},{activeDriver:true,isPlatformAdmin:true}]) assert.equal(isDedicatedDriverWorkspace({...defaults,...x}),false);
});
test('legacy app deep links land in driver-specific account and verification; 2FA stays accessible',()=>{
  for(const path of ['/app/driver','/app/verify-2fa']) assert.equal(driverLandingRedirect(path,true),null);
  for(const path of ['/app/dashboard','/app/marketplace','/app/herd','/app/supplier','/app/vet']) assert.equal(driverLandingRedirect(path,true),'/app/driver');
  assert.equal(driverLandingRedirect('/app/settings',true),'/app/driver?view=account');
  assert.equal(driverLandingRedirect('/app/settings/profile',true),'/app/driver?view=account');
  assert.equal(driverLandingRedirect('/app/settings/driver-profile',true),'/app/driver?view=verification');
  assert.equal(driverLandingRedirect('/app/settings',true,'#driver-profile'),'/app/driver?view=verification');
  assert.equal(driverLandingRedirect('/app/dashboard',false),null);
});
test('only submitted pending driver sees the new tour; no generic shell or job tabs before verification',async()=>{
  assert.equal(driverTourEligible('PENDING_VERIFICATION'),true);
  for(const status of [undefined,null,'REJECTED','VERIFIED','SUSPENDED','EXPIRED']) assert.equal(driverTourEligible(status),false);
  const shell=await source('app/app/app-shell.tsx'), page=await source('app/app/driver/page.tsx'), signup=await source('app/signup/page.tsx'), profile=await source('components/driver/profile-panel.tsx');
  assert.ok(shell.indexOf('if (driverRedirect) return')<shell.indexOf('<GuidedTour groups={visibleGroups} />'));
  assert.ok(shell.indexOf("if (isDriverOnlyAccount && pathname === '/app/driver')")<shell.indexOf('<GuidedTour groups={visibleGroups} />'));
  assert.ok(page.indexOf('if(!driver)return')<page.indexOf('<DriverPendingTour'));
  assert.match(page,/\{verified&&<nav/);
  assert.match(profile,/\{verified&&<><section/);
  assert.match(signup,/dairiq_signup_intent: signupRole/);
});
