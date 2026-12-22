import test from 'node:test';
import assert from 'node:assert/strict';
import { formatPerformanceKes, performanceConversion, nairobiPerformanceMonth, validPerformanceMonth } from '../../lib/staff-sales-performance.ts';
test('format exact minor units without imprecise floating point arithmetic',()=>{
  assert.equal(formatPerformanceKes('0'),'KSh 0.00');
  assert.equal(formatPerformanceKes('7'),'KSh 0.07');
  assert.equal(formatPerformanceKes('123456'),'KSh 1,234.56');
  assert.equal(formatPerformanceKes('9007199254740993123'),'KSh 90,071,992,547,409,931.23');
  assert.equal(formatPerformanceKes('1.5'),'Unavailable');
});
test('conversion uses all referrals and zero cohort is not a percentage',()=>{
  assert.equal(performanceConversion(0,0),'—');
  assert.equal(performanceConversion(0,5),'0.0%');
  assert.equal(performanceConversion(2,3),'66.7%');
  assert.equal(performanceConversion(5,5),'100.0%');
});
test('month selection uses Nairobi boundary, disallows future and invalid months',()=>{
  const now=new Date('2026-12-31T21:00:00.000Z');
  assert.equal(nairobiPerformanceMonth(now),'2027-01');
  assert.equal(nairobiPerformanceMonth(new Date(now.getTime()-1)),'2026-12');
  assert.equal(validPerformanceMonth('2027-01',now),true);
  assert.equal(validPerformanceMonth('2027-02',now),false);
  assert.equal(validPerformanceMonth('2026-13',now),false);
  assert.equal(validPerformanceMonth('1999-12',now),false);
  assert.equal(validPerformanceMonth('',now),false);
});
