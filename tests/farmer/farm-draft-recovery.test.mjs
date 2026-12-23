import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const src=p=>readFile(new URL('../../'+p,import.meta.url),'utf8');
const ts=(await import('typescript')).default;
const {outputText}=ts.transpileModule(await src('lib/signup-journey.ts'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}});
const {parseFarmSignupDraft,farmDraftFromMetadata,preferFarmDraft,farmDraftFingerprint,shouldAutoFinishFarmDraft}=await import('data:text/javascript;base64,'+Buffer.from(outputText).toString('base64'));
const id='74d15eb4-29d3-4e0c-a5f2-0c0afe960acf';
test('partial drafts preserve exact details and do not create a farm automatically',()=>{
 const partial={id,name:' Example Farm ',county:'Uasin Gishu',town:'',location:'Hill Road',resumeOnly:true,savedAt:'2026-12-23T23:20:00Z'};
 const draft=parseFarmSignupDraft(JSON.parse(JSON.stringify(partial)));
 assert.deepEqual(draft,{...partial,name:'Example Farm'});
 assert.equal(shouldAutoFinishFarmDraft(draft,false),false);
 assert.equal(shouldAutoFinishFarmDraft({...draft,town:'Eldoret'},true),false);
 assert.equal(shouldAutoFinishFarmDraft({...draft,town:'Eldoret',resumeOnly:false},true),true);
 assert.equal(shouldAutoFinishFarmDraft({id,name:'Example Farm',county:'Uasin Gishu',town:'Eldoret'},true),true);
});
test('recover definite legacy farmer fields, never infer a farm name from a generic personal name',()=>{
 assert.deepEqual(farmDraftFromMetadata({farmName:'Example Farm',farmCounty:'Uasin Gishu',farmTown:'Eldoret',farm_location:'Hill Road'},id),{id,name:'Example Farm',county:'Uasin Gishu',town:'Eldoret',location:'Hill Road',resumeOnly:true});
 assert.equal(farmDraftFromMetadata({name:'Personal Name',dairiq_signup_intent:'farmer'},id),null);
 assert.deepEqual(farmDraftFromMetadata({dairiq_farm_setup:{name:'Legacy farm',county:'Uasin Gishu'}},id),{id,name:'Legacy farm',county:'Uasin Gishu',town:'',resumeOnly:true});
 const partial={id,name:'Saved farm',county:'',town:'',resumeOnly:true};
 assert.deepEqual(farmDraftFromMetadata({dairiq_farm_setup:partial,farmName:'Old name'},id),partial);
});
test('local unsynced edits win only over an older draft of the same identity',()=>{
 const remote={id,name:'Farm',county:'Uasin Gishu',town:'',savedAt:'2026-12-23T23:20:00Z'};
 const local={...remote,town:'Eldoret',savedAt:'2026-12-23T23:20:10Z'};
 assert.equal(preferFarmDraft(remote,local),local);
 assert.equal(preferFarmDraft(local,remote),local);
 assert.equal(preferFarmDraft(remote,{...local,id:'71416eb4-29d3-4e0c-a5f2-0c0afe960acf'}),remote);
 assert.notEqual(farmDraftFingerprint(remote),farmDraftFingerprint(local));
});
test('signup recovery saves draft before any farm creation and safely flushes on sign out',async()=>{
 const page=await src('app/app/farm-onboarding/page.tsx'),shell=await src('components/app/onboarding-shell.tsx');
 assert.match(page,/supabase.auth.updateUser\(\{data:\{dairiq_farm_setup:value\}\}\)/);
 assert.ok(page.indexOf('await persist(submitted)')<page.indexOf(".from('farms').insert"));
 assert.match(page,/await persist\(snapshot\(true\)\);await signOut\(\)/);
 assert.match(page,/orgs.length===1\?\{org_id:orgs\[0\].id\}/);
 assert.match(page,/sessionStorage\.setItem\(key,JSON.stringify\(draft\)\)/);
 assert.match(shell,/role!=='farmer'&&<Button variant="ghost"/);
});
