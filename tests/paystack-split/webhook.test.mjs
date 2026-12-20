import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { verifyWebhookSignature, pilotWebhookKey } from "../../supabase/functions/_shared/paystack-webhook-signature.ts";
const msg=Buffer.from('{"event":"charge.success","data":{"reference":"synthetic"}}');
const key="synthetic-test-key";
const modernKey="synthetic-webhook-key";
const h=(k,b)=>createHmac("sha512",k).update(b).digest("hex");
const at=Math.floor(Date.now()/1000);
const modern=(ts,k=modernKey,b=msg)=>"t="+ts+",v1=test:"+h(k,Buffer.concat([Buffer.from(ts+"."),b]));
test("legacy raw-body HMAC, invalid signature and altered payload",async()=>{
 assert.equal(await verifyWebhookSignature(msg,null,h(key,msg),key,undefined),true);
 assert.equal(await verifyWebhookSignature(Buffer.from("different"),null,h(key,msg),key,undefined),false);
 assert.equal(await verifyWebhookSignature(msg,null,null,key,undefined),false);
});
test("timestamped HMAC preserves deployed verification precedence, freshness and raw bytes",async()=>{
 assert.equal(await verifyWebhookSignature(msg,modern(at),null,key,modernKey),true);
 assert.equal(await verifyWebhookSignature(msg,modern(at-301),h(key,msg),key,modernKey),false);
 assert.equal(await verifyWebhookSignature(msg,modern(at,"wrong"),h(key,msg),key,modernKey),false);
 assert.equal(await verifyWebhookSignature(msg,modern(at),h(key,msg),key,undefined),true);
 assert.equal(await verifyWebhookSignature(Buffer.from("altered"),modern(at),null,key,modernKey),false);
});
test("pilot signing configuration cannot borrow a different ordinary key's modern signing secret",()=>{
 assert.equal(pilotWebhookKey("sk_test_fixture","sk_live_other","live-webhook",undefined),undefined);
 assert.equal(pilotWebhookKey("sk_test_fixture","sk_test_fixture","test-webhook",undefined),"test-webhook");
 assert.equal(pilotWebhookKey("sk_test_fixture","sk_live_other","live-webhook","test-webhook"),"test-webhook");
});
