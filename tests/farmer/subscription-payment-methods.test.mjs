import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const source = path => readFileSync(new URL('../../'+path, import.meta.url),'utf8');

test('renewal and eligible paid plan changes use the same M-PESA/card labels with no Apple Pay', () => {
 const ui=source('app/app/settings/page.tsx');
 const copy=source('lib/i18n/pages/settings.ts');
 const selector=source('components/account/subscription-payment-options.tsx');
 assert.doesNotMatch(ui,/apple_pay|ApplePaySession|applePayAvailable|settings\.sub\.applePay|payWithApplePay/i);
 assert.equal((ui.match(/<SubscriptionPaymentOptions/g)||[]).length,2);
 assert.match(selector,/t\('settings\.sub\.card'\)/);
 assert.match(selector,/t\(paystackEnabled \? 'settings\.sub\.mpesaDirect' : 'settings\.sub\.mpesa'\)/);
 assert.doesNotMatch(selector,/Apple Pay|apple_pay/i);
 assert.match(ui,/paymentMethod === 'card' \? t\('settings\.sub\.payWithCard'\) : t\('settings\.sub\.payWithMpesa'\)/);
 assert.match(copy,/'settings\.sub\.card': 'M-PESA or Card'/);
 assert.match(copy,/'settings\.sub\.card': 'M-PESA au Kadi'/);
 assert.match(copy,/'settings\.sub\.payWithCard': 'Pay with M-PESA or card'/);
 // A hosted checkout callback remains correct even when direct M-PESA is the default.
 assert.match(ui,/setPaymentMethod\('card'\); setRecoveryChecking\(true\); setPayStatus\('pending'\)/);
});

async function runCheckout({ price=1499, eligible=true, blocked=false, recovery='READY', channels=['apple_pay'] }={}) {
 let handler, requests=[], inserts=[];
 function query(table) {
  const values={
    org_memberships:{role:'OWNER',status:'ACTIVE'},
    subscription_plans:{id:'plan',name:'Growth',monthly_price:price,annual_price:17900,currency:'KES',is_active:true},
    organisations:{name:'Synthetic farm'},
    payments:{id:'synthetic-payment'},
  };
  const q={
    select:()=>q,eq:()=>q,
    maybeSingle:async()=>({data:values[table],error:null}),
    single:async()=>({data:values[table],error:null}),
    insert:row=>{inserts.push(row);return q;},
    update:()=>q,
  };
  return q;
 }
 const client={
  auth:{getUser:async()=>({data:{user:{id:'synthetic-user',email:'test@example.invalid'}},error:null})},
  from:query,
  rpc:async()=>({data:{eligible,action:'activate'},error:null}),
 };
 const entry=source('supabase/functions/paystack-checkout/index.ts').replace(/^import .*;\r?\n/gm,'');
 runInNewContext(stripTypeScriptTypes(entry),{
  Deno:{serve(fn){handler=fn;},env:{get:()=> 'fake-test-value'}},
  createClient:()=>client, collectionProviderBlock:async()=>blocked?{status:409,body:{error:'Disabled'}}:null,
  recoverSubscriptionSwitch:async()=>({status:recovery}),
  crypto:{randomUUID:()=> 'synthetic-payment'}, Response, Request, console,
  fetch:async(url,opts)=>{
   assert.equal(url,'https://api.paystack.co/transaction/initialize');
   requests.push(JSON.parse(opts.body));
   return Response.json({status:true,data:{access_code:'fake-access',authorization_url:'https://example.invalid/checkout'}});
  },
 });
 const result=await handler(new Request('https://example.invalid/paystack-checkout',{
  method:'POST',headers:{Authorization:'Bearer synthetic-jwt','Content-Type':'application/json'},
  body:JSON.stringify({orgId:'org',planId:'plan',billingCycle:'monthly',callbackUrl:'https://example.invalid',channels}),
 }));
 return {status:result.status,body:await result.json(),requests,inserts};
}

test('new subscription Paystack initialization only permits card and mobile money, ignoring client channel injection', async()=>{
 const result=await runCheckout();
 assert.equal(result.status,200);
 assert.equal(result.requests.length,1);
 assert.deepEqual(result.requests[0].channels,['card','mobile_money']);
 assert.equal(result.requests[0].amount,149900);
 assert.equal(result.requests[0].currency,'KES');
 assert.match(result.requests[0].metadata.cancel_action,/payment=cancelled&reference=/);
 assert.equal(result.inserts.length,1);
 assert.equal(result.inserts[0].provider,'paystack');
 assert.equal(result.body.url,'https://example.invalid/checkout');
});
test('free, ineligible, provider-disabled and unresolved payments never initialize another Paystack checkout', async()=>{
 for(const options of [{price:0},{eligible:false},{blocked:true},{recovery:'PREVIOUS_PAYMENT_CHECKING'}]){
  const result=await runCheckout(options);
  assert.equal(result.requests.length,0);
  assert.equal(result.inserts.length,0);
 }
});
