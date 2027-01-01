import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {hostedSubscriptionCheckoutUrl,pendingSubscriptionCheckoutUrl} from '../../lib/subscription-hosted-checkout.ts';

const url='https://checkout.paystack.com/synthetic-session';
const checkout={url,scope:'user:org',paymentId:'pending',planId:'growth',billingCycle:'monthly'};
const ctx={scope:'user:org',paymentId:'pending',planId:'growth',billingCycle:'monthly',paystackEnabled:true,pending:true,eligible:true};

test('only the HTTPS Paystack hosted checkout URL is eligible for automatic navigation or manual link',()=>{
 assert.equal(hostedSubscriptionCheckoutUrl(url),url);
 for(const invalid of [null,'','javascript:alert(1)','http://checkout.paystack.com/fake','https://checkout.paystack.com.evil.invalid/x','https://evil.invalid/checkout.paystack.com','https://user@checkout.paystack.com/x','https://checkout.paystack.com:444/x','https://checkout.paystack.com/']) assert.equal(hostedSubscriptionCheckoutUrl(invalid),null);
});
test('fallback is tied to exact outstanding payment, scope, plan and cycle; no link after terminal result or provider disabled',()=>{
 assert.equal(pendingSubscriptionCheckoutUrl(checkout,ctx),url);
 for(const changed of [{scope:'other'},{paymentId:'other'},{planId:'different'},{billingCycle:'annual'},{paystackEnabled:false},{pending:false},{eligible:false}]) assert.equal(pendingSubscriptionCheckoutUrl(checkout,{...ctx,...changed}),null);
 assert.equal(pendingSubscriptionCheckoutUrl(null,ctx),null);
});
test('settings uses direct hosted navigation and exposes the same existing checkout action next to amount on both paths',()=>{
 const s=readFileSync(new URL('../../app/app/settings/page.tsx',import.meta.url),'utf8');
 const component=readFileSync(new URL('../../components/account/subscription-payment-options.tsx',import.meta.url),'utf8');
 assert.match(s,/if \(window\.self === window\.top\)/);
 assert.match(s,/window\.location\.assign\(checkoutUrl\)/);
 assert.doesNotMatch(s,/window\.open\(/);
 assert.match(s,/setPendingCheckout\(\{url:checkoutUrl,scope:recoveryScope,paymentId:result\.paymentId,planId:selectedPlan,billingCycle\}\)/);
 assert.equal((s.match(/checkoutUrl=\{checkoutLink\}/g)||[]).length,2);
 assert.equal((s.match(/\{!checkoutLink && <Button/g)||[]).length,2);
 assert.match(s,/disabled=\{paymentControlsLocked \|\| !eligiblePlan\(plan\)\}/);
 assert.match(s,/if \(paymentControlsLocked \|\| selectedPlan\) return;\s*const pendingEffectiveAt/);
 assert.match(component,/<a href=\{checkoutUrl\} target="_top"/);
 assert.ok(component.indexOf("settings.sub.amountDue")<component.indexOf('<a href={checkoutUrl}'));
 assert.doesNotMatch(s,/href=\{paystackCheckoutUrl\}/);
});
