import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeDestination, destinationFingerprint, protectDetails, readDetails, recipientBody, matchingRecipient, exactFee, transferBody, availableKesBalance, verifiedTransfer, provisionMpesaRecipient, paystackTestRequest} from '../../supabase/functions/_shared/marketplace-paystack-mpesa.ts';
import {mpesaInitializeBody,verifySplitTransaction} from '../../supabase/functions/_shared/marketplace-paystack-split.ts';
const secret='sk_test_synthetic';
const bands=[{min_minor:1000,max_minor:150000,fee_minor:2000},{min_minor:150001,max_minor:2000000,fee_minor:4000},{min_minor:2000001,max_minor:25000000,fee_minor:6000}];
const businessBands=[{min_minor:100,max_minor:150000,fee_minor:4000},{min_minor:150001,max_minor:1000000,fee_minor:8000}];
const d={id:'synthetic-destination',supplier_id:'synthetic-supplier',kind:'WALLET',holder_name:'Synthetic supplier',recipient_code:'RCP_test',recipient_id:'123'};
const details={number:'0712345678',accountReference:null};
const recipient={domain:'test',currency:'KES',active:true,is_deleted:false,id:123,recipient_code:'RCP_test',name:'Synthetic supplier',type:'mobile_money',details:{bank_code:'MPESA',account_number:'0712345678',account_name:null}};
const w={id:'withdrawal',destination_id:d.id,supplier_id:d.supplier_id,recipient_code:d.recipient_code,recipient_id:d.recipient_id,kind:'WALLET',gross_minor:100000,fee_minor:2000,net_minor:98000,reference:'mkt-mw-synthetic-reference',status:'RESERVED'};
const tx={domain:'test',currency:'KES',source:'balance',reference:w.reference,amount:98000,fee_charged:2000,transfer_code:'TRF_synthetic',status:'success',recipient};
test('wallet, Till and Paybill create distinct recipient types and preserve business reference',()=>{
 assert.deepEqual(normalizeDestination('WALLET','+254712345678',''),details);
 assert.equal(normalizeDestination('WALLET','123456',null),null);
 for(const [kind,code] of [['TILL','MPTILL'],['PAYBILL','MPPAYBILL']]){
  assert.equal(normalizeDestination(kind,'123456',''),null);
  const dd=normalizeDestination(kind,'123456','SYNTH-01');
  const ddest={...d,kind};
  assert.equal(recipientBody(ddest,dd).bank_code,code);
  assert.equal(recipientBody(ddest,dd).type,'mobile_money_business');
  assert.equal(transferBody({...w,kind},ddest,dd).account_reference,'SYNTH-01');
 }
 assert.equal(recipientBody(d,details).type,'mobile_money');
});
test('destination encryption authenticates holder and details, never accepts a live key',async()=>{
 const fp=await destinationFingerprint(d.supplier_id,d.kind,d.holder_name,details);
 const encrypted=await protectDetails(secret,fp,details);
 assert.ok(!encrypted.includes(details.number));
 assert.deepEqual(await readDetails(secret,{...d,fingerprint:fp,encrypted_details:encrypted}),details);
 await assert.rejects(readDetails(secret,{...d,holder_name:'Other',fingerprint:fp,encrypted_details:encrypted}));
 await assert.rejects(protectDetails('sk_live_fake',fp,details));
});
test('recipient requires exact type, bank code, destination, identity, active test mode and approved name',()=>{
 assert.ok(matchingRecipient(recipient,d,details));
 for(const patch of [{domain:'live'},{active:false},{name:'Other'},{currency:'NGN'},{type:'mobile_money_business'},{recipient_code:'RCP_other'},{id:444},{details:{bank_code:'MPTILL',account_number:details.number}},{details:{bank_code:'MPESA',account_number:'0700000000'}}]){
  assert.equal(matchingRecipient({...recipient,...patch},d,details),false);
 }
});
test('fee fixed-point calculation uses net amount, rejects gaps and overlapping tiers',()=>{
 assert.deepEqual(exactFee(100000,bands),{fee:2000,net:98000});
 assert.deepEqual(exactFee(152000,bands),{fee:2000,net:150000});
 assert.equal(exactFee(152001,bands),null);
 assert.equal(exactFee(154000,bands),null);
 assert.deepEqual(exactFee(154001,bands),{fee:4000,net:150001});
 assert.deepEqual(exactFee(100000,businessBands),{fee:4000,net:96000});
 assert.equal(exactFee(100000,[...bands,bands[0]]),null);
 assert.equal(exactFee(999,bands),null);
});
test('withdrawal sends net only and balance check is inclusive gross KES',()=>{
 assert.equal(transferBody(w,d,details).amount,98000);
 assert.equal(transferBody(w,d,details).source,'balance');
 assert.equal(availableKesBalance([{currency:'KES',balance:100000},{currency:'USD',balance:1000}]),100000);
 assert.equal(availableKesBalance([{currency:'USD',balance:100000}]),null);
 assert.equal(availableKesBalance([{currency:'KES',balance:1},{currency:'KES',balance:2}]),null);
 assert.throws(()=>transferBody({...w,net_minor:100000},d,details));
 assert.throws(()=>transferBody({...w,recipient_code:'RCP_other'},d,details));
});
test('exact transfer verification: status, test domain, reference, amount, recipient, actual fee and business reference',()=>{
 assert.deepEqual(verifiedTransfer(tx,w,d,details),{p_reference:w.reference,p_code:'TRF_synthetic',p_status:'success',p_fee:2000});
 for(const patch of [{domain:'live'},{currency:'USD'},{amount:100000},{reference:'wrong'},{source:'other'},{fee_charged:-1},{recipient:{...recipient,recipient_code:'RCP_other'}}])assert.throws(()=>verifiedTransfer({...tx,...patch},w,d,details));
 assert.equal(verifiedTransfer({...tx,status:'reversed',fee_charged:0},w,d,details).p_status,'reversed');
 assert.equal(verifiedTransfer({...tx,fee_charged:4000},w,d,details).p_fee,4000); // SQL quarantines mismatch.
 const bd={...d,kind:'PAYBILL'}, bdetails={number:'123456',accountReference:'SYNTH-01'}, bw={...w,kind:'PAYBILL'};
 const br={...recipient,type:'mobile_money_business',details:{bank_code:'MPPAYBILL',account_number:'123456'}};
 assert.throws(()=>verifiedTransfer({...tx,recipient:br},bw,bd,bdetails));
 assert.equal(verifiedTransfer({...tx,recipient:br,account_reference:'SYNTH-01'},bw,bd,bdetails).p_status,'success');
});
test('merchant checkout has no split or bank subaccount; verify unsplit KES test charge',()=>{
 const l={order_id:'order',payment_id:'p',reference:'mkt-mpesa-test',route:'MPESA_TRANSFER',subaccount_code:null,provider_account_id:null,gross_minor:200000,supplier_minor:190000,commission_minor:10000};
 const create=mpesaInitializeBody(l,'test@example.invalid','https://example.invalid','mobile_money');
 assert.equal(create.amount,200000);assert.equal(create.subaccount,undefined);assert.equal(create.transaction_charge,undefined);
 const charge={status:'success',domain:'test',reference:l.reference,currency:'KES',amount:200000,id:111,fees:3000,channel:'mobile_money',subaccount:{},split:{}};
 assert.equal(verifySplitTransaction(charge,l).p_provider_account_id,null);
 for(const patch of [{domain:'live'},{subaccount:{id:123}},{split:{id:2}},{amount:199999},{fees:null}])assert.throws(()=>verifySplitTransaction({...charge,...patch},l));
});
test('recipient creation then re-verification, and reconciliation-only retry',async()=>{
 let posts=0;const recorded=[];
 const fresh={...d,recipient_code:null,recipient_id:null};
 const deps={get:async path=>path.startsWith('/transferrecipient?')?{data:posts?[{...recipient,description:'dairiq-test-mpesa-'+d.id}]:[],meta:{pageCount:posts?1:0}}:{data:recipient},create:async()=>{posts++;return {data:recipient};},record:async(...args)=>recorded.push(args)};
 await provisionMpesaRecipient(fresh,'CREATE',details,deps);assert.equal(posts,1);assert.deepEqual(recorded.at(-1),['RCP_test','123',true]);
 await provisionMpesaRecipient(d,'VERIFY',details,deps);assert.equal(posts,1);
 await provisionMpesaRecipient(fresh,'CREATE',details,deps);assert.equal(posts,1); // existing matching Paystack recipient reused
 await provisionMpesaRecipient(fresh,'RECONCILE',details,deps);assert.equal(posts,1);assert.equal(recorded.at(-1)[2],true);
 await provisionMpesaRecipient(fresh,'RECONCILE',details,{...deps,get:async()=>({data:[],meta:{pageCount:1}})});assert.equal(posts,1);assert.equal(recorded.at(-1)[2],false);
 await assert.rejects(paystackTestRequest('sk_live_fake','/transfer',{}));
});
