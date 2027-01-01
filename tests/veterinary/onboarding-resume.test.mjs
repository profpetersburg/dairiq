import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const src=p=>readFile(new URL('../../'+p,import.meta.url),'utf8');
const ts=(await import('typescript')).default;
const {outputText}=ts.transpileModule(await src('lib/signup-journey.ts'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}});
const {needsSignupRecovery,recoveryRedirect,supplierResumeStep,vetResumeStep,signupIntentFromMetadata,signupDestination}=await import('data:text/javascript;base64,'+Buffer.from(outputText).toString('base64'));
test('legacy confirmed role-free users can recover from any last route without guessing a role',()=>{
 assert.equal(needsSignupRecovery(false,null,'/app/dashboard'),true);
 assert.equal(recoveryRedirect('/app/dashboard',true),'/app/resume-onboarding');
 for(const [path,role] of [['/app/driver','driver'],['/app/supplier/onboarding','supplier'],['/app/vet/onboarding','veterinarian'],['/app/farm-onboarding','farmer']])assert.equal(recoveryRedirect(path,true),'/app/resume-onboarding?intent='+role);
 for(const role of ['driver','supplier','veterinarian','farmer'])assert.equal(needsSignupRecovery(false,role,'/app/dashboard'),false);
 assert.equal(needsSignupRecovery(false,'driver','/app/resume-onboarding'),true);
 assert.equal(needsSignupRecovery(true,null,'/app/dashboard'),false);
 for(const p of ['/app/verify-2fa','/app/resume-onboarding'])assert.equal(recoveryRedirect(p,true),null);
});
test('draft resume chooses first incomplete persisted step; pending shows review; rejected permits correction',()=>{
 assert.equal(supplierResumeStep('DRAFT',false,true,true),0);
 assert.equal(supplierResumeStep('DRAFT',true,false,false),1);
 assert.equal(supplierResumeStep('DRAFT',true,true,false),2);
 assert.equal(supplierResumeStep('DRAFT',true,true,true),3);
 assert.equal(supplierResumeStep('PENDING_VERIFICATION',true,false,false),3);
 assert.equal(supplierResumeStep('REJECTED',true,true,true),0);
 assert.equal(vetResumeStep('DRAFT',false,true),0);
 assert.equal(vetResumeStep('DRAFT',true,false),1);
 assert.equal(vetResumeStep('DRAFT',true,true),2);
 assert.equal(vetResumeStep('UNDER_REVIEW',true,false),2);
 assert.equal(vetResumeStep('REJECTED',true,true),0);
});
test('recovery uses authenticated user metadata only and guards before general workspace',async()=>{
 const shell=await src('app/app/app-shell.tsx'),page=await src('app/app/resume-onboarding/page.tsx');
 assert.match(shell,/recoveryRedirect\(pathname,needsResume\)/);
 assert.ok(shell.indexOf('if (otherRedirect) return')<shell.indexOf('<GuidedTour groups={visibleGroups} />'));
 assert.match(shell,/accountWorkspace === 'public' && user && !loading && !farmLoading && !workspaceError && twoFactorChecked/);
 assert.match(page,/supabase.auth.updateUser\(\{data:\{dairiq_signup_intent:choice\}\}\)/);
 assert.doesNotMatch(page,/\.from\(|\.rpc\(|signUp\(/);
});

test('legacy referral signup resumes the original role without a chooser',()=>{
 for(const [type,expected,path] of [
    ['driver','driver','/app/driver'],
    ['farmer','farmer','/app/farm-onboarding'],
    ['supplier','supplier','/app/supplier/onboarding'],
    ['vet','veterinarian','/app/vet/onboarding'],
    ['veterinarian','veterinarian','/app/vet/onboarding']
 ]){
  const role=signupIntentFromMetadata({dairiq_staff_referral:{code:'TEST-CODE',type}});
  assert.equal(role,expected);assert.equal(needsSignupRecovery(false,role,'/app/dashboard'),false);assert.equal(signupDestination(role),path);
 }
 assert.equal(signupIntentFromMetadata({dairiq_signup_intent:'supplier',dairiq_staff_referral:{type:'driver',code:'TEST'}}),'supplier');
 assert.equal(signupIntentFromMetadata({dairiq_staff_referral:{type:'any',code:'TEST'}}),null);
 assert.equal(signupIntentFromMetadata({dairiq_staff_referral:{type:'admin',code:'TEST'}}),null);
 assert.equal(signupIntentFromMetadata({dairiq_staff_referral:{type:'driver'}}),null);
 assert.equal(signupIntentFromMetadata(null),null);
});
test('the application shell resolves both explicit and referral onboarding hints before routing',async()=>{
 const shell=await src('app/app/app-shell.tsx');
 assert.match(shell,/const intent = signupIntentFromMetadata\(user\?\.user_metadata\)/);
 assert.ok(shell.indexOf('const intent = signupIntentFromMetadata')<shell.indexOf('const needsResume = needsSignupRecovery'));
});
