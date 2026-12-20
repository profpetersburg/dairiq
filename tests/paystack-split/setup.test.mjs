import test from 'node:test';
import assert from 'node:assert/strict';
import { eligibleKenyanBanks, settlementFingerprint, encryptAccount, decryptAccount, providerReadiness, createSubaccountBody, findMarkedSubaccounts, providerMarker, publicSetupStatus } from '../../supabase/functions/_shared/marketplace-paystack-supplier-setup.ts';

const supplier='synthetic-supplier', number='0123456047456';
const fingerprint=await settlementFingerprint(supplier,'68',number);
const d={id:'synthetic-destination',supplier_id:supplier,fingerprint,bank_code:'68',bank_name:'Synthetic Kenya Bank',account_last4:'7456',provider_code:null,provider_account_id:null,provider_state:'CREATING'};
const r={business_name:'Synthetic Supplier',review_state:'APPROVED'};
const p={id:123,subaccount_code:'ACCT_synthetic',business_name:'Synthetic Supplier',settlement_bank:'Synthetic Kenya Bank',account_number:number,domain:'test',currency:'KES',active:true,settlement_schedule:'AUTO',is_verified:true};
test('bank directory excludes mobile money, non-KES, inactive and unsupported bank types',()=>{
  const bank={code:'68',name:'Synthetic Kenya Bank',type:'kepss',currency:'KES',active:true};
  assert.deepEqual(eligibleKenyanBanks([bank,{...bank,code:'69',type:'mobile_money'},{...bank,code:'70',active:false},{...bank,code:'71',currency:'USD'}]),[{code:'68',name:'Synthetic Kenya Bank'}]);
});
test('account number is protected with authenticated encryption, identity is stable and bound to destination',async()=>{
  const secret='sk_test_synthetic_not_real';
  const cipher=await encryptAccount(secret,fingerprint,number);
  assert.ok(!cipher.includes(number));
  assert.equal(await decryptAccount(secret,fingerprint,cipher),number);
  assert.notEqual(await encryptAccount(secret,fingerprint,number),cipher);
  assert.notEqual(await settlementFingerprint(supplier,'69',number),fingerprint);
  await assert.rejects(()=>decryptAccount(secret,'wrong-destination',cipher));
  await assert.rejects(()=>encryptAccount('sk_live_fake',fingerprint,number));
});
test('provider readiness requires matching bank/account/business and verified automatic test settlement',async()=>{
  assert.equal(await providerReadiness(p,d,r,p.subaccount_code,'123'),'READY');
  assert.equal(await providerReadiness({...p,is_verified:false},d,r,p.subaccount_code,'123'),'PENDING_VERIFICATION');
  for (const bad of [{account_number:'999999'},{settlement_bank:'Wrong bank'},{business_name:'Other business'},{domain:'live'},{currency:'USD'},{active:false},{settlement_schedule:'MANUAL'},{id:999}]) {
    assert.equal(await providerReadiness({...p,...bad},d,r,p.subaccount_code,'123'),'NEEDS_ATTENTION');
  }
});
test('create body uses bank code, no mobile rail, and unique recovery marker',()=>{
  const b=createSubaccountBody(d,r,number);
  assert.equal(b.settlement_bank,'68');
  assert.equal(b.account_number,number);
  assert.equal(b.business_name,r.business_name);
  assert.equal(b.description,providerMarker(d.id));
  assert.equal(b.percentage_charge,0);
  assert.deepEqual(findMarkedSubaccounts([{...p,description:b.description},{...p,subaccount_code:'ACCT_other',description:'other'}],d.id),[{code:p.subaccount_code,id:'123'}]);
});
test('setup status cannot indicate ready based only on create or local approval',()=>{
  assert.equal(publicSetupStatus(null,null,false),'Not set up');
  assert.equal(publicSetupStatus({...r,review_state:'PENDING'},{...d,provider_state:'READY'},true),'Pending verification');
  assert.equal(publicSetupStatus(r,{...d,provider_state:'PENDING_VERIFICATION'},false),'Pending verification');
  assert.equal(publicSetupStatus(r,{...d,provider_state:'NEEDS_ATTENTION'},false),'Needs attention');
  assert.equal(publicSetupStatus(r,{...d,provider_state:'READY'},false),'Needs attention');
  assert.equal(publicSetupStatus(r,{...d,provider_state:'READY'},true),'Ready');
});

test('mocked provider create, retry and timeout reconciliation never POST twice',async()=>{
  const { provisionClaim }=await import('../../supabase/functions/_shared/marketplace-paystack-supplier-setup.ts');
  const secret='sk_test_synthetic_not_real';
  const dest={...d,encrypted_account:await encryptAccount(secret,fingerprint,number)};
  const request={...r,id:'synthetic-request'};
  let calls=0;const states=[];
  const deps={
    create:async body=>{calls++;assert.equal(body.description,providerMarker(d.id));return {data:p};},
    get:async path=>path.startsWith('/subaccount?')?{data:[{...p,description:providerMarker(d.id)}],meta:{pageCount:1}}:{data:p},
    record:async(code,id,state)=>states.push([code,id,state]),
  };
  await provisionClaim({mode:'CREATE',request,destination:dest},secret,deps);
  assert.equal(calls,1);
  assert.deepEqual(states.map(s=>s[2]),['PENDING_VERIFICATION','READY']);
  await provisionClaim({mode:'VERIFY',request,destination:{...dest,provider_code:p.subaccount_code,provider_account_id:'123'}},secret,deps);
  assert.equal(calls,1);
  // Another synthetic destination: create request reached the provider but timed out.
  const timeoutDeps={...deps,create:async()=>{calls++;throw new Error('synthetic timeout');}};
  await provisionClaim({mode:'CREATE',request,destination:dest},secret,timeoutDeps);
  assert.equal(states.at(-1)[2],'NEEDS_ATTENTION');
  await provisionClaim({mode:'RECONCILE',request,destination:dest},secret,timeoutDeps);
  assert.equal(calls,2);
  assert.equal(states.at(-1)[2],'READY');
  await provisionClaim({mode:'RECONCILE',request,destination:dest},secret,{...timeoutDeps,get:async()=>({data:[],meta:{pageCount:1}})});
  assert.equal(calls,2);
  assert.equal(states.at(-1)[2],'NEEDS_ATTENTION');
});

test('production bank encryption, provider identity and markers are domain-separated',async()=>{
  const liveSecret='sk_live_synthetic_not_real';
  const liveFingerprint=await settlementFingerprint(supplier,'68',number,'live');
  assert.notEqual(liveFingerprint,fingerprint);
  const cipher=await encryptAccount(liveSecret,liveFingerprint,number,'live');
  assert.equal(await decryptAccount(liveSecret,liveFingerprint,cipher,'live'),number);
  await assert.rejects(()=>decryptAccount('sk_test_synthetic',liveFingerprint,cipher,'test'));
  assert.notEqual(providerMarker(d.id,'live'),providerMarker(d.id,'test'));
  assert.equal(await providerReadiness({...p,domain:'live'},{...d,fingerprint:liveFingerprint},r,p.subaccount_code,String(p.id),'live'),'READY');
  assert.notEqual(await providerReadiness(p,{...d,fingerprint:liveFingerprint},r,p.subaccount_code,String(p.id),'live'),'READY');
});
