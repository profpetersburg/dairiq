import test from 'node:test';
import assert from 'node:assert/strict';
import { eligibleForSplit, splitInitializeBody, verifiedTestAccount, verifySplitTransaction, splitTestSecret, bankSplitContext, supplierSplitSelected } from '../../supabase/functions/_shared/marketplace-paystack-split.ts';

const order = { id: 'order', supplier_id: 'supplier', currency: 'KES', fulfilment_method: 'COLLECTION', delivery_fee: 0, wallet_applied_amount: 0, total_amount: 2000, balance_due_amount: 2000, selected_driver_id: null };
const ledger = { order_id: 'order', payment_id: 'pay', reference: 'mkt-split-test', subaccount_code: 'ACCT_test', provider_account_id: '123', gross_minor: 200000, supplier_minor: 190000, commission_minor: 10000, payment_state: 'PENDING', authorization_url: null };
const tx = { id: 12345, status: 'success', domain: 'test', reference: ledger.reference, currency: 'KES', amount: 200000, fees: 3000, subaccount: { id: 123, subaccount_code: ledger.subaccount_code }, channel: 'card' };
test('only collection with no wallet or driver is eligible', () => {
  assert.equal(eligibleForSplit(order), true);
  for (const excluded of [{ fulfilment_method: 'DELIVERY' }, { wallet_applied_amount: 1 }, { balance_due_amount: 1999 }, { delivery_fee: 1 }, { currency: 'USD' }, { selected_driver_id: 'driver' }]) {
    assert.equal(eligibleForSplit({ ...order, ...excluded }), false);
  }
});
test('fixed commission and account fee bearer; hosted card/mobile money only', () => {
  const body = splitInitializeBody(ledger, 'qa@example.invalid', 'https://staging.example.invalid', 'all');
  assert.equal(body.amount, 200000);
  assert.equal(body.transaction_charge, 10000);
  assert.equal(body.subaccount, 'ACCT_test');
  assert.equal(body.bearer, 'account');
  assert.deepEqual(body.channels, ['card', 'mobile_money']);
  assert.equal(body.amount - body.transaction_charge, 190000);
});
test('provider account must be active, verified, automatic KES test settlement', () => {
  const a = { id: 123, subaccount_code: 'ACCT_test', active: true, is_verified: true, currency: 'KES', domain: 'test', settlement_schedule: 'AUTO' };
  assert.equal(verifiedTestAccount(a, 'ACCT_test', '123'), true);
  for (const bad of [{ is_verified: false }, { active: false }, { domain: 'live' }, { currency: 'NGN' }, { settlement_schedule: 'MANUAL' }, { id: 456 }]) assert.equal(verifiedTestAccount({ ...a, ...bad }, 'ACCT_test', '123'), false);
});
test('verification requires exact amount, reference, test domain, currency, fee, supplier and eligible channel', () => {
  const v = verifySplitTransaction(tx, ledger);
  assert.equal(v.p_fee_minor, 3000);
  assert.equal(ledger.commission_minor - v.p_fee_minor, 7000);
  for (const bad of [{ status: 'failed' }, { domain: 'live' }, { reference: 'other' }, { currency: 'USD' }, { amount: 199999 }, { fees: null }, { fees: -1 }, { subaccount: {} }, { subaccount: { id: 456 } }, { channel: 'bank' }, { transaction_charge: 9999 }, { bearer: 'subaccount' }]) assert.throws(() => verifySplitTransaction({ ...tx, ...bad }, ledger));
  assert.equal(verifySplitTransaction({ ...tx, channel: 'mobile_money' }, ledger).p_channel, 'mobile_money');
});
test('strict staging-only test secret guard reuses the existing Edge Function secret', () => {
  const old = globalThis.Deno;
  try {
    const env = { SUPABASE_URL: 'https://qggzkwovufvxcqyuxzla.supabase.co', PAYSTACK_SECRET_KEY: 'sk_test_existing' };
    globalThis.Deno = { env: { get: k => env[k] } };
    assert.equal(splitTestSecret(), 'sk_test_existing');
    env.PAYSTACK_SECRET_KEY = 'sk_live_fake';
    assert.equal(splitTestSecret(), null);
    env.PAYSTACK_SECRET_KEY = 'sk_test_';
    assert.equal(splitTestSecret(), null);
    delete env.PAYSTACK_SECRET_KEY;
    assert.equal(splitTestSecret(), null);
    env.PAYSTACK_SECRET_KEY = 'sk_test_existing';
    env.PAYSTACK_SPLIT_TEST_SECRET_KEY = 'sk_test_explicit';
    assert.equal(splitTestSecret(), 'sk_test_explicit');
    env.PAYSTACK_SPLIT_TEST_SECRET_KEY = 'sk_live_fake';
    assert.equal(splitTestSecret(), null);
    env.PAYSTACK_SPLIT_TEST_SECRET_KEY = '';
    assert.equal(splitTestSecret(), null);
    env.PAYSTACK_SPLIT_TEST_SECRET_KEY = 'sk_test_explicit';
    env.SUPABASE_URL = 'https://not-staging.supabase.co';
    assert.equal(splitTestSecret(), null);
    delete env.PAYSTACK_SPLIT_TEST_SECRET_KEY;
    assert.equal(splitTestSecret(), null);
    delete env.SUPABASE_URL;
    assert.equal(splitTestSecret(), null);
  } finally { globalThis.Deno = old; }
});

test('production bank split uses only the existing live Paystack secret and canonical callback', () => {
  const old = globalThis.Deno;
  try {
    const env = { SUPABASE_URL:'https://jnfnoaiacssshqjvzuag.supabase.co', PAYSTACK_SECRET_KEY:'sk_live_synthetic', PAYSTACK_SPLIT_TEST_SECRET_KEY:'sk_test_synthetic' };
    globalThis.Deno = { env:{get:k=>env[k]} };
    assert.deepEqual(bankSplitContext(), {domain:'live',callbackOrigin:'https://dairiq.com',secret:'sk_live_synthetic'});
    assert.equal(splitTestSecret(),null);
    env.PAYSTACK_SECRET_KEY='sk_test_synthetic';
    assert.equal(bankSplitContext(),null);
    env.PAYSTACK_SECRET_KEY='sk_live_';
    assert.equal(bankSplitContext(),null);
    env.SUPABASE_URL='https://unknown.supabase.co';
    assert.equal(bankSplitContext(),null);
    env.SUPABASE_URL='https://qggzkwovufvxcqyuxzla.supabase.co';
    assert.equal(bankSplitContext().domain,'test');
  } finally { globalThis.Deno=old; }
});
test('live bank verification accepts only live provider results and never test charges', () => {
  const live={...ledger,provider_domain:'live'};
  assert.equal(verifySplitTransaction({...tx,domain:'live'},live).p_domain,'live');
  assert.throws(()=>verifySplitTransaction(tx,live));
  assert.throws(()=>verifySplitTransaction({...tx,domain:'live'},ledger));
  const a={id:123,subaccount_code:'ACCT_test',active:true,is_verified:true,currency:'KES',domain:'live',settlement_schedule:'AUTO'};
  assert.equal(verifiedTestAccount(a,'ACCT_test','123','live'),true);
  assert.equal(verifiedTestAccount({...a,domain:'test'},'ACCT_test','123','live'),false);
});

test('bank split enrollment is opt-in; unknown suppliers retain ordinary checkout, DB failures fail closed', async()=>{
  const make=(data,error=null)=>({from(table){
    assert.equal(table,'marketplace_paystack_split_accounts');
    return {select(field){assert.equal(field,'checkout_enabled');return {eq(column,id){
      assert.equal(column,'supplier_id');assert.equal(id,'supplier');
      return {maybeSingle:async()=>({data,error})};
    }}}};
  }});
  assert.equal(await supplierSplitSelected(make(null),'supplier'),false);
  assert.equal(await supplierSplitSelected(make({checkout_enabled:false}),'supplier'),false);
  assert.equal(await supplierSplitSelected(make({checkout_enabled:true}),'supplier'),true);
  await assert.rejects(()=>supplierSplitSelected(make(null,{message:'synthetic error'}),'supplier'));
});
