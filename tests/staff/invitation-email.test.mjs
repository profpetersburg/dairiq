import assert from 'node:assert/strict';
import test from 'node:test';
import { staffInviteOrigin, staffInviteEmail, submitStaffInvite } from '../../supabase/functions/send-staff-invite/email.ts';

const invite={attempt_id:'qa-id',email:'staff@example.invalid',name:'QA staff',code:'synthetic-code',expires_at:'2026-12-24T11:00:00Z'};
const prod='https://dairiq.com';
test('environment links are fixed and code is never in URL or subject',()=>{
 const stage=staffInviteOrigin('https://qggzkwovufvxcqyuxzla.supabase.co/');
 assert.equal(stage,'https://profpetersburg-dairi-f71x.bolt.host');
 assert.equal(staffInviteOrigin('https://jnfnoaiacssshqjvzuag.supabase.co'),prod);
 assert.equal(staffInviteOrigin('https://other.example.invalid'),null);
 const mail=staffInviteEmail(invite,stage,'noreply@dairiq.com');
 assert.deepEqual(mail.to,[invite.email]); assert.match(mail.text,/bolt\.host\/staff\/login/);
 assert.ok(mail.text.includes(invite.code)); assert.ok(!mail.subject.includes(invite.code)); assert.ok(!mail.text.includes('/staff/login?'));
 assert.match(mail.html,/href="https:\/\/profpetersburg-dairi-f71x\.bolt\.host\/staff\/login"/);
 assert.ok(!mail.html.includes('/staff/login?')); assert.match(mail.text,/Sign in with existing account/); assert.match(mail.text,/Create my account/); assert.match(mail.text,/Forgot password/); assert.match(mail.text,/invitation-only/); assert.match(mail.text,/authenticator app/); assert.ok(mail.html.includes(invite.code));
});
test('existing sender and unique request key are used; only explicit provider acceptance is reported',async()=>{
 const result=await submitStaffInvite(invite,prod,'configured@example.invalid','test-key',async(url,options)=>{
  assert.equal(url,'https://api.resend.com/emails');
  assert.equal(options.headers['Idempotency-Key'],'staff-invitation/qa-id');
  assert.equal(JSON.parse(options.body).from,'DairiQ <configured@example.invalid>');
  return new Response(JSON.stringify({id:'qa-ref'}),{status:200});
 });
 assert.deepEqual(result,{status:'accepted',ref:'qa-ref'});
});
test('provider rejection, malformed success and timeout are not reported as sent',async()=>{
 const send=fn=>submitStaffInvite(invite,prod,'noreply@dairiq.com','test-key',fn);
 assert.deepEqual(await send(async()=>new Response('',{status:400})),{status:'failed'});
 assert.deepEqual(await send(async()=>new Response('',{status:503})),{status:'unknown'});
 assert.deepEqual(await send(async()=>new Response('{}',{status:200})),{status:'unknown'});
 assert.deepEqual(await send(async()=>{throw Error('timeout')}),{status:'unknown'});
});

test('email names and invitation details are HTML escaped; production call to action is correct',()=>{
 const mail=staffInviteEmail({...invite,name:'<img src=x onerror=alert(1)>'},prod,'noreply@dairiq.com');
 assert.ok(!mail.html.includes('<img src=x')); assert.match(mail.html,/&lt;img/);
 assert.match(mail.html,/href="https:\/\/dairiq\.com\/staff\/login"/);
 assert.ok(!mail.html.includes('bolt.host'));
});
