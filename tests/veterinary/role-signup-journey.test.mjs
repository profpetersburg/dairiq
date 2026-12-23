import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const src=p=>readFile(new URL('../../'+p,import.meta.url),'utf8');
const ts=(await import('typescript')).default;
const {outputText}=ts.transpileModule(await src('lib/signup-journey.ts'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}});
const { signupDestination,signupIntent,standalonePartner,partnerLandingRedirect,pendingPartnerTour,farmerLandingRedirect,parseFarmSignupDraft,farmSignupDestination }=await import('data:text/javascript;base64,'+Buffer.from(outputText).toString('base64'));
test('role choice survives signup/sign-in and never changes backend authorization',()=>{
 for(const [role,route] of [['farmer','/app/farm-onboarding'],['driver','/app/driver'],['supplier','/app/supplier/onboarding'],['veterinarian','/app/vet/onboarding']]) assert.equal(signupDestination(signupIntent(role)),route);
 assert.equal(signupDestination(signupIntent('admin')),'/app/dashboard');
 for(const role of ['supplier','veterinarian']){
  const x={profile:false,intent:role,role,path:'/app/dashboard',hasOtherWorkspace:false,admin:false};
  assert.equal(standalonePartner(x),true);
  assert.equal(standalonePartner({...x,intent:null,profile:true}),true);
  assert.equal(standalonePartner({...x,hasOtherWorkspace:true}),false);
  assert.equal(standalonePartner({...x,admin:true}),false);
 }
});
test('pending partners cannot open operational screens, and farmer waits for saved farm',()=>{
 for(const root of ['/app/supplier','/app/vet']){
  for(const route of ['/app/dashboard','/app/marketplace',root,root+'/payouts',root+'/invoices'])assert.equal(partnerLandingRedirect(route,root,true,false),root+'/onboarding');
  for(const route of [root+'/onboarding',root+'/settings','/app/verify-2fa'])assert.equal(partnerLandingRedirect(route,root,true,false),null);
  assert.equal(partnerLandingRedirect(root+'/orders',root,true,true),null);
  assert.equal(partnerLandingRedirect('/app/settings',root,true,false),root+'/settings');
 }
 assert.equal(farmerLandingRedirect('/app/marketplace',true),'/app/farm-onboarding');
 assert.equal(farmerLandingRedirect('/app/farm-onboarding',true),null);
 assert.equal(pendingPartnerTour('supplier','PENDING_VERIFICATION'),true);
 for(const status of ['PENDING','UNDER_REVIEW'])assert.equal(pendingPartnerTour('veterinarian',status),true);
 for(const role of ['supplier','veterinarian'])for(const status of [null,'DRAFT','REJECTED','APPROVED'])assert.equal(pendingPartnerTour(role,status),false);
});
test('farmer draft persists exact county and town, stable retry id and optional plan across email confirmation',async()=>{
 const draft={id:'74d15eb4-29d3-4e0c-a5f2-0c0afe960acf',name:' Example Farm ',county:'Uasin Gishu',town:'Eldoret',plan:'71416eb4-29d3-4e0c-a5f2-0c0afe960acf',cycle:'annual'};
 assert.deepEqual(parseFarmSignupDraft(JSON.parse(JSON.stringify(draft))),{...draft,name:'Example Farm'});
 assert.equal(farmSignupDestination(parseFarmSignupDraft(draft)),'/app/settings?plan='+draft.plan+'&cycle=annual');
 assert.equal(parseFarmSignupDraft({...draft,id:'not-a-uuid'}),null);
 const signup=await src('app/signup/page.tsx'), page=await src('app/app/farm-onboarding/page.tsx'), shell=await src('app/app/app-shell.tsx'), supplier=await src('app/app/supplier/layout.tsx');
 assert.match(signup,/dairiq_farm_setup:/);
 assert.doesNotMatch(signup,/\.from\('organisations'\)\s*\.insert/);
 assert.match(signup,/if \(!data.session\) \{ setConfirmEmail\(true\)/);
 assert.match(page,/id:submitted.id,name:submitted.name,county:submitted.county,town:submitted.town,location:submitted.location\|\|submitted.town/);
 assert.match(page,/dairiq_farm_setup:null/);
 assert.match(supplier,/approved && !applicantRoute \? <OrdersProvider>/);
 assert.match(shell,/isFarmMember && !isPlatformAdmin[\s\S]*?<FarmerWelcome/);
});