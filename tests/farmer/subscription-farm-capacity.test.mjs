import test from 'node:test';
import assert from 'node:assert/strict';
import {planFarmLimit,planFarmEligibility,planChangeNeedsSchedule} from '../../lib/subscription-renewal.ts';
const plan=(id,limit)=>({id,monthly_price:100,annual_price:1000,entitlements:{max_animals:{enabled:true,limit:100},max_farms:{enabled:true,limit}}});
test('farm capacity is a lifetime limit; one farm default and legacy aliases',()=>{
 assert.equal(planFarmLimit({id:'default',monthly_price:0,annual_price:0}),1);
 for(const key of ['maxf_arms','farm','farms','multi_farm']) assert.equal(planFarmLimit({entitlements:{[key]:{enabled:true,limit:5}}}),5);
 assert.equal(planFarmLimit({entitlements:{max_farms:{enabled:false,limit:-1},farms:{enabled:true,limit:-1}}}),1);
 assert.equal(planFarmEligibility(plan('one',1),2),false);
 assert.equal(planFarmEligibility(plan('two',2),2),true);
 assert.equal(planFarmEligibility(plan('unlimited',-1),1000),true);
 assert.equal(planFarmEligibility(plan('two',2),null),false);
});
test('smaller farm allowance is scheduled rather than replacing prepaid plan',()=>{
 assert.equal(planChangeNeedsSchedule(plan('small',2),plan('big',5),{plan_id:'big',status:'ACTIVE',billing_cycle:'monthly',paid_through_at:'2027-01-30'},'monthly',Date.parse('2027-01-02')),true);
});
