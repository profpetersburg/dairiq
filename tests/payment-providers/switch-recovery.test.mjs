import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyStoredPaystackAttempt, reconcileSubscriptionAttempt, reconcileMarketplaceAttempt, recoverSubscriptionSwitch, recoverMarketplaceSwitch } from '../../supabase/functions/_shared/paystack-switch-recovery.ts';

const base = {id:'previous',org_id:'farm',order_id:'order',plan_id:'plan',billing_cycle:'monthly',user_id:'farmer',amount:100,currency:'KES',status:'PENDING',paystack_reference:'old-ref',provider_checkout_id:'old-ref',provider:'paystack',failure_reason:null};
const tx = status => ({status,reference:'old-ref',amount:10000,currency:'KES'});
const response = (status, overrides={}) => async (url, options) => {
  assert.match(url,/\/transaction\/verify\/old-ref$/);
  assert.equal(options.method,'GET');
  return new Response(JSON.stringify({status:true,data:{...tx(status),...overrides}}));
};
for(const status of ['failed','abandoned','success','pending','ongoing','processing','reversed','unknown']){
  test('Paystack verify: '+status,async()=>{
    const result=await verifyStoredPaystackAttempt(base,'test-key',response(status));
    assert.equal(result.kind,['failed','abandoned'].includes(status)?'terminal':status==='success'?'success':'checking');
  });
}
test('timeout, API failure, invalid payload, wrong reference, amount or currency never prove failure',async()=>{
  for(const fetcher of [
    async()=>{throw new DOMException('Timeout','AbortError')},
    async()=>new Response('unavailable',{status:503}),
    async()=>new Response(JSON.stringify({status:false,data:tx('failed')})),
    async()=>new Response('not JSON'),
    response('abandoned',{reference:'other'}),
    response('failed',{amount:9999}),
    response('success',{currency:'USD'}),
    response('success',{metadata:{payment_id:'other'}})
  ]) assert.equal((await verifyStoredPaystackAttempt(base,'test-key',fetcher)).kind,'checking');
  assert.equal((await verifyStoredPaystackAttempt({...base,paystack_reference:null,provider_checkout_id:null},'test-key')).kind,'checking');
});
function fixture(marketplace){
  const table=marketplace?'marketplace_payments':'payments';
  const attempt={...base,updated_at:'2026-12-21T20:01:00Z'};
  const order={id:'order',status:'PENDING_PAYMENT'};
  const writes=[];
  const settings={id:true,paystack_enabled:false,updated_at:'2026-12-21T20:00:00Z'};
  let reconciliations=0;
  const db={
    from(name){
      let filters=[],update=null,one=false;
      const chain={
        select(){return chain;},eq(k,v){filters.push(r=>r[k]===v);return chain;},
        in(k,v){filters.push(r=>v.includes(r[k]));return chain;},
        gte(k,v){filters.push(r=>r[k]>=v);return chain;},
        order(){return chain;},limit(){return chain;},
        update(v){update=v;return chain;},
        maybeSingle(){one=true;return chain;},single(){one=true;return chain;},
        then(resolve){
          const rows=({[table]:[attempt],marketplace_orders:[order],platform_payment_provider_settings:[settings],org_subscriptions:[{org_id:'farm',plan_id:'plan',status:'ACTIVE',paid_through_at:'2099-01-01'}]})[name]||[];
          const selected=rows.filter(r=>filters.every(fn=>fn(r)));
          if(update) for(const r of selected){Object.assign(r,update);writes.push({name,...update});}
          resolve({data:one?(selected[0]||null):selected,error:null});
        }
      };return chain;
    },
    async rpc(name,params){
      assert.equal(params.p_payment_id,'previous');
      writes.push({name});
      if(name==='fail_marketplace_payment'){
        if(attempt.status==='PENDING')Object.assign(attempt,{status:'FAILED',failure_reason:params.p_reason});
        return {data:attempt,error:null};
      }
      assert.equal(name,marketplace?'confirm_marketplace_payment':'activate_paystack_subscription');
      const already=attempt.status===(marketplace?'SUCCEEDED':'COMPLETED');
      if(!already){reconciliations++;attempt.status=marketplace?'SUCCEEDED':'COMPLETED';attempt.completed_at='2098-01-01';if(marketplace)order.status='PAID';}
      return {data:marketplace?attempt:{success:true,already_processed:true},error:null};
    }
  };
  return {db,attempt,order,writes,settled:()=>reconciliations,webhook(){attempt.status=marketplace?'SUCCEEDED':'COMPLETED';attempt.completed_at='2098-01-01';if(marketplace)order.status='PAID';}};
}
for(const marketplace of [false,true]){
  const kind=marketplace?'marketplace':'subscription';
  const reconcile=marketplace?reconcileMarketplaceAttempt:reconcileSubscriptionAttempt;
  const recover=marketplace?recoverMarketplaceSwitch:recoverSubscriptionSwitch;
  const id=marketplace?'order':'farm';
  test(kind+' fresh retry after closed checkout: terminal abandonment releases only stored attempt',async()=>{
    const f=fixture(marketplace);
    const result=await recover(f.db,id,'key',async a=>{assert.equal(a.id,'previous');return {kind:'terminal',tx:tx('abandoned')}});
    assert.equal(result.status,'READY');assert.equal(f.attempt.status,'FAILED');
    assert.match(f.attempt.failure_reason,/PAYSTACK_CONFIRMED_TERMINAL/);
    assert.equal(f.settled(),0);
  });
  test(kind+' timeout keeps previous attempt pending, no mutation or new charge',async()=>{
    const f=fixture(marketplace);
    const result=await recover(f.db,id,'key',async()=>({kind:'checking'}));
    assert.equal(result.status,'PREVIOUS_PAYMENT_CHECKING');
    assert.equal(f.attempt.status,'PENDING');assert.deepEqual(f.writes,[]);
  });
  test(kind+' late success during retry (webhook wins verification race) blocks new charge',async()=>{
    const f=fixture(marketplace);
    const result=await recover(f.db,id,'key',async()=>{f.webhook();return {kind:'checking'}});
    assert.equal(result.status,'COMPLETED');assert.deepEqual(f.writes,[]);
  });
  test(kind+' Paystack success reconciles once despite repeated status requests',async()=>{
    const f=fixture(marketplace);
    const verify=async()=>({kind:'success',tx:tx('success')});
    assert.equal((await reconcile(f.db,f.attempt,'key',verify)).status,'COMPLETED');
    assert.equal((await reconcile(f.db,f.attempt,'key',verify)).status,'COMPLETED');
    assert.equal(f.settled(),1);
  });
  test(kind+' a verified abandoned attempt turns successful before direct request is sent',async()=>{
    const f=fixture(marketplace);
    assert.equal((await recover(f.db,id,'key',async()=>({kind:'terminal',tx:tx('abandoned')}))).status,'READY');
    assert.equal((await recover(f.db,id,'key',async()=>({kind:'success',tx:tx('success')}))).status,'COMPLETED');
    assert.equal(f.settled(),1);
  });
}
