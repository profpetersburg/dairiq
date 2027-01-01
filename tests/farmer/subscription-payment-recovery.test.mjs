import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSubscriptionVerificationGate, classifySubscriptionVerification } from '../../lib/subscription-payment-recovery.ts';
import { verifyStoredPaystackAttempt } from '../../supabase/functions/_shared/paystack-switch-recovery.ts';

test('five automatic checks are bounded and back off; manual and visibility-return checks cannot overlap',()=>{
 const gate=createSubscriptionVerificationGate(0);
 assert.equal(gate.begin('automatic',14999),false);
 assert.equal(gate.begin('automatic',15000),true);
 assert.equal(gate.begin('return',26000),false); // still in-flight
 gate.finish();
 assert.equal(gate.begin('return',16000),false); // minimum interval
 for (const time of [45000,105000,225000,465000]) {
  assert.equal(gate.begin('automatic',time),true); gate.finish();
 }
 assert.equal(gate.begin('automatic',1000000),false);
 assert.equal(gate.begin('return',1000000),false);
 assert.equal(gate.begin('manual',1000000),true);gate.finish();
 assert.equal(gate.begin('manual',1000001),false);
});
test('return accelerates the first check but only within the same bounded gate',()=>{
 const gate=createSubscriptionVerificationGate(0);
 assert.equal(gate.begin('return',1000),true);gate.finish();
 assert.equal(gate.begin('automatic',16000),false);
 assert.equal(gate.begin('manual',11000),true);gate.finish();
});
test('only successful HTTP verification with terminal result unlocks the frontend',()=>{
 for(const status of ['PENDING','PREVIOUS_PAYMENT_CHECKING','ongoing','processing','abandoned',undefined]){
  assert.equal(classifySubscriptionVerification(true,{status}),'checking');
 }
 for(const status of ['COMPLETED','FAILED']) assert.equal(classifySubscriptionVerification(false,{status}),'checking');
 assert.equal(classifySubscriptionVerification(true,{status:'COMPLETED'}),'completed');
 assert.equal(classifySubscriptionVerification(true,{status:'FAILED'}),'failed');
 assert.equal(classifySubscriptionVerification(true,null),'checking');
});
test('Demo3-like cancellation is not terminal until Paystack verifies failure or abandonment',async()=>{
 const attempt={id:'demo3-synthetic',amount:1,currency:'KES',status:'PENDING',paystack_reference:'synthetic-ref'};
 const verify=(status,amount=100,reference='synthetic-ref')=>verifyStoredPaystackAttempt(attempt,'fake-test-secret',async url=>{
  assert.equal(url,'https://api.paystack.co/transaction/verify/synthetic-ref');
  return Response.json({status:true,data:{status,amount,currency:'KES',reference}});
 });
 for(const status of ['ongoing','pending','processing','unknown']) assert.equal((await verify(status)).kind,'checking');
 for(const status of ['abandoned','failed']) assert.equal((await verify(status)).kind,'terminal');
 assert.equal((await verify('success')).kind,'success');
 assert.equal((await verify('success',200)).kind,'checking');
 assert.equal((await verify('failed',100,'other')).kind,'checking');
});
test('settings discovers only scoped unresolved Paystack attempts, uses exact verification and never polls their DB row',()=>{
 const s=readFileSync(new URL('../../app/app/settings/page.tsx',import.meta.url),'utf8');
 assert.match(s,/\.eq\('org_id',subscriptionOrgId\)\.eq\('provider','paystack'\)/);
 assert.match(s,/\.in\('status',\['PENDING','PROCESSING'\]\)/);
 assert.match(s,/body: JSON\.stringify\(\{reference:attempt\.reference,paymentId:attempt\.id \|\| undefined\}\)/);
 assert.match(s,/classifySubscriptionVerification\(response\.ok, result\)/);
 assert.match(s,/window\.addEventListener\('focus',onReturn\)/);
 assert.match(s,/document\.addEventListener\('visibilitychange',onReturn\)/);
 assert.match(s,/paymentMethod === 'card' \|\| paystackAttempt\) return;/);
 assert.match(s,/if \(paystackAttempt\) \{ await verifyPaystackPayment\(paystackAttempt, 'manual'\); return; \}/);
 assert.equal((s.match(/\{previousPaymentNotice\}/g)||[]).length,1);
 assert.match(s,/!recoveryScope \|\| recoveryLookupLoading/);
 assert.doesNotMatch(s,/No reference — just refresh and show success/);
});
