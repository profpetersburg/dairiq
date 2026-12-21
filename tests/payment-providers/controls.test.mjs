import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { collectionProviderBlock } from '../../supabase/functions/_shared/payment-provider-controls.ts';

const mock = (data, error = null) => ({
  from(table) {
    assert.equal(table, 'platform_payment_provider_settings');
    return { select() { return { eq(column, value) {
      assert.equal(column, 'id'); assert.equal(value, true);
      return { async single() { return { data, error }; } };
    } }; } };
  },
});
for (const [mpesa, paystack] of [[true,true],[true,false],[false,true]]) {
  test(`provider mode mpesa=${mpesa}, paystack=${paystack}`, async () => {
    const db = mock({ mpesa_enabled: mpesa, paystack_enabled: paystack });
    for (const [provider, allowed] of [['mpesa',mpesa], ['paystack',paystack]]) {
      const result = await collectionProviderBlock(db, provider);
      if (allowed) assert.equal(result, null);
      else { assert.equal(result.status,409); assert.equal(result.body.code,'PAYMENT_PROVIDER_DISABLED'); }
    }
  });
}
test('missing, invalid, or inaccessible settings fail closed', async () => {
  for (const db of [mock(null), mock({mpesa_enabled:true,paystack_enabled:false}, {message:'fail'}), mock({mpesa_enabled:false,paystack_enabled:false}), mock({mpesa_enabled:'true',paystack_enabled:false}), {from(){throw Error('unavailable')}}]) {
    for (const provider of ['mpesa','paystack']) assert.equal((await collectionProviderBlock(db,provider)).status, 503);
  }
});
const routes = {
  'process-payment':'mpesa','paystack-checkout':'paystack',
  'marketplace-payment':'mpesa','marketplace-paystack':'paystack',
  'vet-mpesa-checkout':'mpesa','vet-paystack-checkout':'paystack',
  'vet-subscription-checkout':'paystack','modela-proxy':'mpesa',
};
test('all new collections use the centralized guard', () => {
  for (const [route,provider] of Object.entries(routes)) {
    const source = readFileSync(`supabase/functions/${route}/index.ts`, 'utf8');
    assert.match(source, new RegExp(`collectionProviderBlock\\((admin|supabase), "${provider}"\\)`),route);
    assert.match(source,/if \(providerBlock\) return/,route);
  }
  const market = readFileSync('supabase/functions/marketplace-paystack/index.ts','utf8');
  assert.match(market,/if \(action === "initialize"\) \{\s*const providerBlock/);
});
test('all purchase screens read global availability', () => {
  for (const file of ['app/app/settings/page.tsx','app/app/marketplace/checkout/page.tsx','app/app/vet/billing/page.tsx','components/vet/vet-invoices.tsx','app/app/insurance/page.tsx']) {
    assert.match(readFileSync(file,'utf8'),/usePaymentProviders\(\)/,file);
  }
});
