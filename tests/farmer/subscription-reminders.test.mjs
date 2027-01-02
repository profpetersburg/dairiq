import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  isFarmerReminder, isFreeReminderPlan, reminderMatchesCurrentPeriod, renderFarmerReminder, subscriptionReminderUrl,
  REMINDER_DESTINATION,
} from '../../supabase/functions/_shared/farmer-subscription-reminder.ts';
import { SUBSCRIPTION_REMINDER_PATH, subscriptionReminderRequested, isSubscriptionReminderEntry, subscriptionReminderAccessRedirect } from '../../lib/subscription-reminder-route.ts';

const now = Date.parse('2027-01-02T08:00:00Z');
const day = 86_400_000;
const prod = 'https://jnfnoaiacssshqjvzuag.supabase.co';
const stage = 'https://qggzkwovufvxcqyuxzla.supabase.co';
const period = (days) => new Date(now + day * days).toISOString();
function fixture(type = 'subscription_expiring_7d', eventKey = 'sub_7d', days = 6, status = 'ACTIVE', trial = false) {
  const end = period(days);
  const row = { event_type:type, channel:'EMAIL', org_id:'synthetic-org', user_id:'synthetic-owner', dedupe_key:'synthetic-org:'+eventKey+':EMAIL:'+Math.round(Date.parse(end)/1000) };
  const ctx = { ownerUserId:'synthetic-owner', organisationName:'Green & Co <Farm>', subscription:{ org_id:row.org_id, plan_id:'synthetic-plan', status, trial_ends_at:trial ? end : null, paid_through_at:trial ? null : end, grace_period_ends_at:null }, plan:{id:'synthetic-plan',name:'Growth <Premium>',monthly_price:1499,annual_price:17900}, starterEligible:false };
  return {row,ctx};
}
test('paid reminder uses current plan, exact Kenyan expiry, CTA, plain-text alternative and escaped HTML',()=>{
  const {row,ctx}=fixture();
  const mail = renderFarmerReminder(row,ctx,now,prod);
  assert.ok(mail);
  assert.match(mail.subject,/Renew/);
  assert.match(mail.html,/Renew now/);
  assert.match(mail.html,/Growth &lt;Premium&gt;/);
  assert.match(mail.html,/Green &amp; Co &lt;Farm&gt;/);
  assert.match(mail.html,/8 January 2027.*11:00.*EAT/);
  assert.match(mail.html,/https:\/\/dairiq\.com\/app\/settings\?destination=subscription#subscription/);
  assert.match(mail.text,/Renew now:/);
  assert.doesNotMatch(mail.html,/synthetic-owner|synthetic-org|synthetic-plan/);
  ctx.plan.name='Professional';
  assert.match(renderFarmerReminder(row,ctx,now,prod).html,/Professional/);
});
test('trials use subscribe CTA, do not promise an eligible paid plan or unconditional charge',()=>{
  const {row,ctx}=fixture('trial_expiring_3d','trial_3d',2,'TRIAL',true);
  ctx.plan={id:'synthetic-plan',name:'Starter',monthly_price:'0',annual_price:'0'};
  const mail = renderFarmerReminder(row,ctx,now,stage);
  assert.ok(mail);
  assert.match(mail.html,/Subscribe now/);
  assert.match(mail.html,/If your herd qualifies/);
  assert.match(mail.html,/No payment is taken/);
  assert.match(mail.html,/profpetersburg-dairi-f71x\.bolt\.host\/app\/settings\?destination=subscription#subscription/);
  ctx.starterEligible=true;
  assert.equal(renderFarmerReminder(row,ctx,now,stage),null);
});
test('skip stale warning after verified renewal, ownership changes, mismatched or legacy keys and narrower warning window',()=>{
  const {row,ctx}=fixture();
  assert.equal(reminderMatchesCurrentPeriod(row,ctx,now),true);
  assert.equal(reminderMatchesCurrentPeriod(row,ctx,now+3*day),false);
  assert.equal(reminderMatchesCurrentPeriod({...row,dedupe_key:'synthetic-org:sub_7d:EMAIL'},ctx,now),false);
  assert.equal(reminderMatchesCurrentPeriod({...row,dedupe_key:'else:sub_7d:EMAIL:'+Math.round(Date.parse(period(6))/1000)},ctx,now),false);
  assert.equal(reminderMatchesCurrentPeriod(row,{...ctx,ownerUserId:'someone-else'},now),false);
  assert.equal(reminderMatchesCurrentPeriod(row,{...ctx,subscription:{...ctx.subscription,paid_through_at:period(36)}},now),false);
  assert.equal(reminderMatchesCurrentPeriod(row,{...ctx,subscription:{...ctx.subscription,status:'EXPIRED'}},now),false);
  assert.equal(reminderMatchesCurrentPeriod(row,{...ctx,plan:{...ctx.plan,name:''}},now),false);
  assert.equal(reminderMatchesCurrentPeriod(row,{...ctx,plan:{...ctx.plan,id:'other'}},now),false);
  assert.equal(reminderMatchesCurrentPeriod(row,{...ctx,plan:{...ctx.plan,monthly_price:null}},now),false);
});
test('only genuine expiry events render expiry copy and verified perpetual Starter renewals never send',()=>{
  const {row,ctx}=fixture('access_restricted','access_restricted',-1,'EXPIRED');
  assert.match(renderFarmerReminder(row,ctx,now,prod).html,/Your paid subscription period has ended/);
  assert.equal(reminderMatchesCurrentPeriod(row,{...ctx,subscription:{...ctx.subscription,status:'ACTIVE'}},now),false);
  const trial=fixture('trial_expired','trial_expired',-1,'EXPIRED',true);
  assert.match(renderFarmerReminder(trial.row,trial.ctx,now,prod).html,/Your free trial has ended/);
  trial.ctx.subscription.paid_through_at=period(-0.5);
  assert.equal(reminderMatchesCurrentPeriod(trial.row,trial.ctx,now),false);
  const active=fixture();
  active.ctx.plan={id:'synthetic-plan',name:'Starter',monthly_price:0,annual_price:0};
  assert.equal(isFreeReminderPlan(active.ctx.plan),true);
  assert.match(renderFarmerReminder(active.row,active.ctx,now,prod).html,/Choose a plan/);
  active.ctx.starterEligible=true;
  assert.equal(reminderMatchesCurrentPeriod(active.row,active.ctx,now),false);
  const anotherFree=fixture();
  anotherFree.ctx.plan={...active.ctx.plan,name:"Special"};
  assert.match(renderFarmerReminder(anotherFree.row,anotherFree.ctx,now,prod).html,/Choose a plan/);
  const starterExpired=fixture("access_restricted","access_restricted",-1,"EXPIRED");
  starterExpired.ctx.plan=active.ctx.plan;
  const expiredMail=renderFarmerReminder(starterExpired.row,starterExpired.ctx,now,prod);
  assert.match(expiredMail.html,/Choose a plan/);
  assert.doesNotMatch(expiredMail.html,/paid subscription period/);
  starterExpired.ctx.starterEligible=true;
  assert.equal(reminderMatchesCurrentPeriod(starterExpired.row,starterExpired.ctx,now),false);
  const cancelled=fixture('subscription_expired','sub_expired_cancelled',-1,'EXPIRED');
  cancelled.ctx.plan=active.ctx.plan;
  assert.match(renderFarmerReminder(cancelled.row,cancelled.ctx,now,prod).html,/Choose a plan/);
});
test('payment overdue only if real active grace period remains and all event windows are bounded',()=>{
  const {row,ctx}=fixture('payment_overdue','payment_overdue',-1,'ACTIVE');
  assert.equal(reminderMatchesCurrentPeriod(row,ctx,now),false);
  ctx.subscription.grace_period_ends_at=period(2);
  assert.equal(reminderMatchesCurrentPeriod(row,ctx,now),true);
  const graceMail=renderFarmerReminder(row,ctx,now,prod);
  assert.match(graceMail.html,/Grace period ends/);
  assert.match(graceMail.html,/before your current grace period ends/);
  assert.doesNotMatch(graceMail.html,/Restore your farm workspace/);
  ctx.subscription.grace_period_ends_at=period(-0.5);
  assert.equal(reminderMatchesCurrentPeriod(row,ctx,now),false);
  for(const [event,key,lower,upper] of [['subscription_expiring_3d','sub_3d',1,3],['subscription_expiring_1d','sub_1d',0,1]]){
    const item=fixture(event,key,upper);
    assert.equal(reminderMatchesCurrentPeriod(item.row,item.ctx,now),true);
    assert.equal(reminderMatchesCurrentPeriod(item.row,item.ctx,now+day*(upper-lower)),false);
  }
});
test('unknown projects do not send a link, known staging and prod origins are exact',()=>{
  assert.equal(subscriptionReminderUrl(prod),'https://dairiq.com'+REMINDER_DESTINATION);
  assert.equal(subscriptionReminderUrl(stage),'https://profpetersburg-dairi-f71x.bolt.host'+REMINDER_DESTINATION);
  assert.equal(REMINDER_DESTINATION,SUBSCRIPTION_REMINDER_PATH);
  assert.equal(subscriptionReminderUrl('https://qggzkwovufvxcqyuxzla.supabase.co.evil.example'),null);
  assert.equal(subscriptionReminderUrl('https://bad.example'),null);
  assert.equal(subscriptionReminderUrl('http://jnfnoaiacssshqjvzuag.supabase.co'),null);
  assert.equal(isFarmerReminder('vet_subscription_expiring_7d'),false);
  assert.equal(isFarmerReminder('reactivated'),false);
  assert.equal(isFarmerReminder('__proto__'),false);
});
test('destination is fixed and ignores other roles/invite requests, without bypassing farm management authorization',()=>{
  assert.equal(subscriptionReminderRequested('subscription'),true);
  for(const value of ['https://evil.example','/app/settings','//evil.example','subscription/other',null]) assert.equal(subscriptionReminderRequested(value),false);
  assert.equal(subscriptionReminderRequested('subscription','driver'),false);
  assert.equal(subscriptionReminderRequested('subscription',null,'invitation'),false);
  assert.equal(isSubscriptionReminderEntry('/app/settings','?destination=subscription'),true);
  assert.equal(isSubscriptionReminderEntry('/app/driver','?destination=subscription'),false);
  assert.equal(subscriptionReminderAccessRedirect(true,true,true),null);
  assert.equal(subscriptionReminderAccessRedirect(true,false,true),'/app/dashboard');
  assert.equal(subscriptionReminderAccessRedirect(true,true,false),'/app/dashboard');
});
test('worker selects standard event only, skips terminal stale rows, maintains idempotency and keeps auth verification',()=>{
  const s=readFileSync(new URL('../../supabase/functions/subscription-notifications/index.ts',import.meta.url),'utf8');
  assert.match(s,/table === "subscription_notifications" && isFarmerReminder\(row.event_type\)/);
  assert.match(s,/\.select\("id, channel, event_type, subject, body, user_id, org_id/);
  assert.match(s,/if \(prepared.error\)/);
  assert.match(s,/org.owner_user_id !== row.user_id/);
  assert.match(s,/is_eligible_perpetual_starter/);
  assert.match(s,/missingRecipient \|\| result.skip\) \? "SKIPPED"/);
  assert.match(s,/"Idempotency-Key": \(row.dedupe_key \|\| row.id\)/);
  assert.match(s,/verify_vet_notification_worker_token/);
  assert.match(s,/html: mail\?\.html \?\? emailHtml\(subject, row.body\)/);
});
test('normal sign-in, OTP and recovery flow carry only the fixed reminder flag; shell role checks remain prior to billing redirect',()=>{
  const shell=readFileSync(new URL('../../app/app/app-shell.tsx',import.meta.url),'utf8');
  const signin=readFileSync(new URL('../../app/signin/page.tsx',import.meta.url),'utf8');
  const mfa=readFileSync(new URL('../../app/app/verify-2fa/page.tsx',import.meta.url),'utf8');
  assert.match(shell,/reminderEntry \? '\/signin\?' \+ SUBSCRIPTION_REMINDER_QUERY/);
  assert.match(shell,/!twoFactorVerified && pathname !== '\/app\/verify-2fa'/);
  assert.match(shell,/subscriptionReminderAccessRedirect\(reminderEntry && !isDriverOnlyAccount, isFarmMember, isOrgOwner \|\| isAdmin\)/);
  assert.ok(shell.indexOf('farmerLandingRedirect(pathname,needsFarmSetup)')<shell.indexOf('subscriptionReminderAccessRedirect(reminderEntry'));
  assert.match(signin,/workspace === 'staff'/);
  assert.match(signin,/subscriptionReminderRequested\(searchParams.get\('destination'\), selectedIntent, inviteToken\)/);
  assert.match(signin,/reminderDestination \? '&'\+SUBSCRIPTION_REMINDER_QUERY/);
  assert.equal((mfa.match(/router.push\(reminderDestination \? SUBSCRIPTION_REMINDER_PATH : signupDestination\(intent\)\)/g)||[]).length,2);
});
