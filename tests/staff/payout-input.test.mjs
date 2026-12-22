import test from 'node:test';
import assert from 'node:assert/strict';
import { amountInput, minorUnits, nairobiDate } from '../../lib/staff-payouts.ts';

test('commission input uses exact positive integer minor units',()=>{
  assert.equal(minorUnits('1000'),100000);
  assert.equal(minorUnits('1.01'),101);
  assert.equal(minorUnits('0.1'),10);
  assert.equal(minorUnits('0.01'),1);
  assert.equal(minorUnits('9999999999.99'),999999999999);
  for(const v of ['','-1','0','0.00','1.001','1e3','NaN','Infinity','1,000','10000000000',' 1','1.'])assert.equal(minorUnits(v),null,v);
  assert.equal(amountInput(101),'1.01');
});
test('monthly payout dates follow Nairobi rather than device timezone',()=>{
  assert.equal(nairobiDate(new Date('2026-12-31T20:59:59Z')),'2026-12-31');
  assert.equal(nairobiDate(new Date('2026-12-31T21:00:00Z')),'2027-01-01');
});
