import test from 'node:test';
import assert from 'node:assert/strict';
import { decimalMinor, displayMinor, statementCsv } from '../../lib/staff-commission-statements.ts';
test('statement amounts preserve exact signed integer text',()=>{
 assert.equal(decimalMinor('1'),'0.01');
 assert.equal(decimalMinor('-123456'),' -1234.56'.trim());
 assert.equal(decimalMinor('900719925474099312345'),'9007199254740993123.45');
 assert.equal(displayMinor('-123456'),'KES -1,234.56');
 assert.equal(decimalMinor('-0'),'0.00');
 assert.throws(()=>decimalMinor('1e4'));
});
test('CSV includes complete signed activity, opening/closing, safe text and exact money',()=>{
 const statement={period:'2026-12-01',currency:'KES',generatedAt:'2026-12-22T00:00:00Z',staffCode:'DQ-123',staffName:'=HYPERLINK("x")',
   openingMinor:'1000',earnedMinor:'0',reversedMinor:'0',paidMinor:'500',recoveredMinor:'200',closingMinor:'700',
   entries:[{date:'2026-12-10',recordedAt:'2026-12-12T00:00:00Z',kind:'paid',earningId:'e',transactionId:'p',acquisitionType:'farmer',amountMinor:'500',deltaMinor:'-500',method:'bank',reference:'  @formula',batchPeriod:'2026-12-01'},
     {date:'2026-12-11',recordedAt:'2026-12-12T00:00:00Z',kind:'recovered',earningId:'e',transactionId:'r',acquisitionType:'farmer',amountMinor:'200',deltaMinor:'200',method:'mpesa',reference:'R-1',batchPeriod:null}]};
 const csv=statementCsv(statement);
 assert.equal(csv.trim().split('\r\n').length,5);
 assert.match(csv,/opening_balance/);assert.match(csv,/closing_balance/);
 assert.ok(csv.includes('"\'=HYPERLINK(""x"")"'));
 assert.ok(csv.includes('"\'  @formula"'));
 assert.match(csv,/KES,5\.00,-5\.00/);assert.match(csv,/KES,2\.00,2\.00/);
});
