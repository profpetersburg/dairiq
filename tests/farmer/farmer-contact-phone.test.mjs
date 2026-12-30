import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const src=p=>readFile(new URL('../../'+p,import.meta.url),'utf8');
const ts=(await import('typescript')).default;
const {outputText}=ts.transpileModule(await src('lib/signup-journey.ts'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}});
const {normalizeKenyanMobile,farmerContactPhone,FARMER_CONTACT_PHONE_KEY,parseFarmSignupDraft,farmDraftFingerprint}=await import('data:text/javascript;base64,'+Buffer.from(outputText).toString('base64'));
test('normalise valid Kenyan mobile formats, including 01 prefixes',()=>{
 for(const v of ['0712345678','+254712345678','254712345678','+254 712 345 678','(0712) 345-678'])assert.equal(normalizeKenyanMobile(v),'+254712345678');
 assert.equal(normalizeKenyanMobile('0112345678'),'+254112345678');
 for(const v of [null,undefined,'','07123456','07123456789','+255712345678','0201234567','07a1234567','++254712345678','2540712345678'])assert.equal(normalizeKenyanMobile(v),null);
});
test('contact stays separate from payment, MFA and delivery numbers',()=>{
 assert.equal(farmerContactPhone({phone:'0712345678',mpesa_phone:'0712345678',delivery_phone:'0712345678'}),'');
 assert.equal(farmerContactPhone({[FARMER_CONTACT_PHONE_KEY]:'0112345678'}),'+254112345678');
});
test('draft recovery preserves entered contact including incomplete input without replacing farm details',()=>{
 const draft={id:'74d15eb4-29d3-4e0c-a5f2-0c0afe960acf',name:'Example Farm',county:'Uasin Gishu',town:'Eldoret',contactPhone:'0712',resumeOnly:true};
 assert.deepEqual(parseFarmSignupDraft(JSON.parse(JSON.stringify(draft))),draft);
 assert.notEqual(farmDraftFingerprint(draft),farmDraftFingerprint({...draft,contactPhone:'0712345678'}));
});
test('new farmer signup requires contact; recovered farm saves contact before creation; settings scoped to farmers',async()=>{
 const signup=await src('app/signup/page.tsx'),onboarding=await src('app/app/farm-onboarding/page.tsx'),settings=await src('app/app/settings/page.tsx'),contact=await src('components/account/farmer-contact-settings.tsx');
 assert.match(signup,/signupRole === 'farmer' && !contactPhone/);
 assert.match(signup,/\[FARMER_CONTACT_PHONE_KEY\]: contactPhone/);
 assert.match(onboarding,/normalizeKenyanMobile\(fields.contactPhone\)/);
 assert.ok(onboarding.indexOf('[FARMER_CONTACT_PHONE_KEY]:contactPhone')<onboarding.indexOf(".from('farms').insert"));
 assert.match(settings,/isFarmMember && !isPlatformAdmin && !isSupplier && !isDriver && !isVeterinarian && <FarmerContactSettings/);
 assert.match(contact,/\[FARMER_CONTACT_PHONE_KEY\]: normalized/);
});
