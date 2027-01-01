import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const src=p=>readFile(new URL('../../'+p,import.meta.url),'utf8');
const ts=(await import('typescript')).default;
const {outputText}=ts.transpileModule(await src('lib/onboarding-tour-content.ts'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}});
const {getOnboardingTour}=await import('data:text/javascript;base64,'+Buffer.from(outputText).toString('base64'));
test('each role has its own onboarding words, step keys and translated content',()=>{
 const roles=['driver','supplier','veterinarian','farmer'];
 const guides=roles.map(role=>getOnboardingTour(role,'en'));
 assert.equal(new Set(guides.map(g=>g.title)).size,4);
 const keys=guides.flatMap(g=>g.steps.map(s=>s.key));
 assert.equal(new Set(keys).size,keys.length);
 assert.match(guides[0].steps.map(s=>s.body).join(' '),/selfie.*vehicle.*delivery/i);
 assert.match(guides[1].steps.map(s=>s.body).join(' '),/pickup location.*M-PESA.*catalogue/i);
 assert.match(guides[2].steps.map(s=>s.body).join(' '),/Veterinary Board.*consultations.*invoices/i);
 assert.match(guides[3].steps.map(s=>s.body).join(' '),/milk.*ration.*finance/i);
 for(const role of roles){const en=getOnboardingTour(role,'en'),sw=getOnboardingTour(role,'sw');assert.notEqual(sw.title,en.title);assert.deepEqual(sw.steps.map(s=>s.key),en.steps.map(s=>s.key));assert.ok(sw.steps.every((s,i)=>s.body!==en.steps[i].body));}
 assert.ok(!getOnboardingTour('farmer','en',false).steps.some(s=>s.key==='finance'));
});
test('role guides do not route through old pages or anchor to old navigation',async()=>{
 for(const p of ['components/app/partner-pending-guide.tsx','components/app/farmer-welcome.tsx','components/driver/pending-tour.tsx']){
  const s=await src(p);assert.doesNotMatch(s,/useRouter|router\.(push|replace)|tour-nav-|href=|document.getElementById/);assert.match(s,/getOnboardingTour/);
 }
 const shell=await src('app/app/app-shell.tsx');
 assert.match(shell,/\{isPlatformAdmin && <GuidedTour groups=\{visibleGroups\} \/>\}/);
 assert.match(shell,/isFarmMember && !isPlatformAdmin[\s\S]*?<FarmerWelcome/);
 const partner=await src('components/app/partner-pending-guide.tsx'),driver=await src('components/driver/pending-tour.tsx');
 assert.match(partner,/pendingPartnerTour\(role,status\)/);
 assert.match(driver,/driverTourEligible\(status\)/);
 assert.match(partner,/localStorage.getItem\(key\)/);
 assert.match(driver,/localStorage.getItem\(key\)/);
});
