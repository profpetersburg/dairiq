import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

function load(path) {
 const code=ts.transpileModule(readFileSync(new URL('../../'+path,import.meta.url),'utf8'), {
  compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}
 }).outputText;
 const module={exports:{}};
 runInNewContext(code,{module,exports:module.exports,require:createRequire(import.meta.url)});
 return module.exports;
}
const {SubscriptionPaymentOptions}=load('components/account/subscription-payment-options.tsx');
const {settingsMessages}=load('lib/i18n/pages/settings.ts');
function render(props={},locale='en') {
 return renderToStaticMarkup(React.createElement(SubscriptionPaymentOptions,{
  method:'card',onMethodChange(){},mpesaEnabled:true,paystackEnabled:true,providersLoading:false,locked:false,
  phone:'',onPhoneChange(){},phoneId:'test-phone',planName:'Growth',currency:'KES',amount:1499,billingCycle:'monthly',
  t:key=>settingsMessages[locale][key],...props
 }));
}
test('Paystack-only: one selected M-PESA or Card option, visible amount and no Apple Pay or phone field',()=>{
 const html=render({mpesaEnabled:false});
 assert.equal((html.match(/<button/g)||[]).length,1);
 assert.match(html,/aria-pressed="true"/);
 assert.match(html,/M-PESA or Card/);
 assert.match(html,/Secure payment/);
 assert.match(html,/KES 1,499/);
 assert.doesNotMatch(html,/Apple Pay|M-PESA \(direct\)|<input/);
});
test('both methods: clear responsive choices, direct-phone field only for M-PESA and locked pending controls',()=>{
 const html=render({method:'mpesa',locked:true});
 assert.equal((html.match(/<button/g)||[]).length,2);
 assert.match(html,/sm:grid-cols-2/);
 assert.match(html,/M-PESA \(direct\)/);
 assert.match(html,/M-PESA or Card/);
 assert.equal((html.match(/aria-pressed="true"/g)||[]).length,1);
 assert.equal((html.match(/<button[^>]+disabled=""/g)||[]).length,2);
 assert.match(html,/<input[^>]+type="tel"[^>]+disabled=""/);
 assert.doesNotMatch(render(),/<input/);
});
test('direct-only and unavailable providers render only legitimate choices; Kiswahili supported',()=>{
 const direct=render({paystackEnabled:false,method:'mpesa'});
 assert.equal((direct.match(/<button/g)||[]).length,1);
 assert.doesNotMatch(direct,/M-PESA or Card/);
 assert.match(direct,/<input/);
 const unavailable=render({mpesaEnabled:false,paystackEnabled:false});
 assert.doesNotMatch(unavailable,/<button|<input/);
 assert.match(unavailable,/temporarily unavailable/);
 const sw=render({mpesaEnabled:false},'sw');
 assert.match(sw,/M-PESA au Kadi/);
 assert.match(sw,/Malipo salama/);
});

test('ready hosted checkout is a full-width same-tab action immediately after amount; no duplicate payment button',()=>{
 const url='https://checkout.paystack.com/synthetic-session';
 const html=render({mpesaEnabled:false,locked:true,checkoutUrl:url});
 assert.match(html,/href="https:\/\/checkout\.paystack\.com\/synthetic-session" target="_self"/);
 assert.match(html,/Open Secure Checkout/);
 assert.ok(html.indexOf('KES 1,499')<html.indexOf('Open Secure Checkout'));
 assert.doesNotMatch(render({paystackEnabled:false,method:'mpesa',checkoutUrl:url}),/Open Secure Checkout/);
 assert.doesNotMatch(render({checkoutUrl:undefined}),/Open Secure Checkout/);
});
