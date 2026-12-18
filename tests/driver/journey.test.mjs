import test from 'node:test';
import assert from 'node:assert/strict';
import {nextAction, completionNeedsProof, isActive, isOffered, sessionExpired, weekStats} from '../../components/driver/journey.ts';
test('job transitions match the server stages, and collection requires dispatched goods', () => {
  const item = {journey_stage: 'TO_SUPPLIER', assignment_status: 'ACCEPTED'};
  assert.equal(nextAction(item).action,'START');
  assert.equal(nextAction({...item,assignment_status:'IN_TRANSIT'}).action,'ARRIVE');
  assert.equal(nextAction({...item,journey_stage:'AT_SUPPLIER',order_status:'ACCEPTED'}).action,null);
  assert.equal(nextAction({...item,journey_stage:'AT_SUPPLIER',order_status:'DISPATCHED'}).action,'PICKUP');
  assert.equal(nextAction({...item,journey_stage:'TO_BUYER'}).action,'ARRIVE');
  assert.equal(nextAction({...item,journey_stage:'AT_BUYER'}).action,'COMPLETE');
  assert.equal(isActive(item),true);
  assert.equal(isOffered({...item,journey_stage:'OFFERED',assignment_status:'ASSIGNED'}),true);
});
test('completion fails closed until proof is known or disabled',()=>{
 const item={journey_stage:'AT_BUYER',has_proof:false};
 assert.equal(completionNeedsProof(item,undefined,false),true);
 assert.equal(completionNeedsProof(item,true,true),false);
 assert.equal(completionNeedsProof({...item,has_proof:true},true,false),false);
 assert.equal(completionNeedsProof(item,false,false),false);
});
test('recognises expired sessions, not transient timeout',()=>{
 assert.equal(sessionExpired({message:'JWT expired'}),true);
 assert.equal(sessionExpired({code:'PGRST301'}),true);
 assert.equal(sessionExpired(new Error('request timeout')),false);
});
test('net earnings use completed journeys and Kenya calendar dates',()=>{
 const rows=[{assignment_status:'COMPLETED',completed_at:'2026-12-17T22:30:00Z',net_earnings:90,fee_to_driver:100,driver_commission_amount:10},{assignment_status:'FAILED',completed_at:'2026-12-18T01:00:00Z',net_earnings:1000},{assignment_status:'COMPLETED',completed_at:'2026-12-01T01:00:00Z',net_earnings:1000}];
 const stats=weekStats(rows,new Date('2026-12-18T09:00:00Z'));
 assert.equal(stats.days.length,7);assert.equal(stats.today.net,90);assert.equal(stats.week.count,1);
});
