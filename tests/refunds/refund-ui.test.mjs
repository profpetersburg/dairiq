import test from 'node:test';
import assert from 'node:assert/strict';
import { currentRefundCase, refundChoiceKey, refundDestination, refundStatus } from '../../lib/marketplace-refunds.ts';

const older = { id:'active', status:'REQUESTED' };
const newer = { id:'history', status:'WALLET_CREDITED' };
const choice = { case_id:'active', amount:120, currency:'KES', payment_method:'MPESA' };
test('actionable refund takes precedence over wallet-only history', () => {
  assert.equal(currentRefundCase([newer,older],choice),older);
  assert.equal(currentRefundCase([newer,older]),older);
  assert.equal(currentRefundCase([newer]),newer);
});
test('dismissal is tied to case and amount, not routine status changes',()=>{
  assert.equal(refundChoiceKey(choice),refundChoiceKey({...choice,status:'UNDER_REVIEW'}));
  assert.notEqual(refundChoiceKey(choice),refundChoiceKey({...choice,amount:121}));
});
test('payment destination and confirmed-only wording',()=>{
  assert.equal(refundDestination(choice),'Original M-Pesa account');
  assert.equal(refundDestination({...choice,payment_method:'CARD'}),'Original payment card');
  assert.match(refundStatus({status:'PROCESSING'}),/not yet confirmed/);
  assert.match(refundStatus({status:'APPROVED'}),/awaiting return/);
  assert.equal(refundStatus({status:'REFUNDED'}),'Refund confirmed');
});
