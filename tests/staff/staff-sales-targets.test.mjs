import test from 'node:test';
import assert from 'node:assert/strict';
import { targetPlanningHorizon, validTargetMonth, parseTargetCount, targetAchievement } from '../../lib/staff-sales-targets.ts';

test('target planning horizon follows the Nairobi month boundary',()=>{
  const now=new Date('2026-12-31T21:00:00Z');
  assert.equal(targetPlanningHorizon(now),'2028-01');
  assert.equal(targetPlanningHorizon(new Date(now.getTime()-1)),'2027-12');
  assert.equal(validTargetMonth('2028-01',now),true);
  assert.equal(validTargetMonth('2028-02',now),false);
  assert.equal(validTargetMonth('2025-12',now),true);
  assert.equal(validTargetMonth('2027-13',now),false);
  assert.equal(validTargetMonth('',now),false);
});
test('target count requires a bounded positive whole number',()=>{
  assert.equal(parseTargetCount('1'),1);
  assert.equal(parseTargetCount('1000000'),1000000);
  for(const value of ['0','-1','1.5','1e2','1000001','01','',' 1','Infinity'])assert.equal(parseTargetCount(value),null);
});
test('achievement does not cap surplus or treat an absent target as zero percent',()=>{
  assert.equal(targetAchievement(0,0),'—');
  assert.equal(targetAchievement(0,5),'0.0%');
  assert.equal(targetAchievement(2,3),'66.7%');
  assert.equal(targetAchievement(10,5),'200.0%');
});
