import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL('../../' + path, import.meta.url), 'utf8');

test('veterinarian payout schema preserves immutable invoice commission and secures account data', async () => {
  const sql = await read('supabase/migrations/20261205090434_vet_earnings_and_payout_requests.sql');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.vet_payout_accounts/i);
  assert.match(sql, /recipient_code text NOT NULL UNIQUE/i);
  assert.match(sql, /destination_masked text NOT NULL/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.vet_payout_requests/i);
  assert.match(sql, /ALTER TABLE public\.vet_payout_accounts ENABLE ROW LEVEL SECURITY/i);
  assert.match(sql, /veterinarian_user_id=\(SELECT auth\.uid\(\)\) OR public\.is_platform_super_admin\(\)/i);
  assert.match(sql, /GRANT SELECT ON public\.vet_payout_accounts,public\.vet_payout_requests TO authenticated/i);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.request_vet_payout\(uuid\) TO authenticated/i);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.claim_vet_payout_request\(uuid,uuid\) TO service_role/i);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.finalize_vet_payout_transfer/i);
  const feeMigration = await read('supabase/migrations/20261205093000_vet_payout_processing_fee.sql');
  assert.match(feeMigration, /payout_fee_up_to_1500/i);
  assert.match(feeMigration, /processing_fee/i);
  assert.match(feeMigration, /v_net:=round\(v_gross-v_fee,2\)/i);
  assert.match(feeMigration, /update_vet_payout_fee_settings/i);
});

test('vet payout requests are serialized and cannot double-reserve ledger entries', async () => {
  const sql = await read('supabase/migrations/20261205090612_vet_payout_request_concurrency_guard.sql');
  assert.match(sql, /vet_payout_one_open_request_per_vet/i);
  assert.match(sql, /FOR UPDATE/i);
  assert.match(sql, /status IN \('REQUESTED','PROCESSING'\)/i);
  assert.match(sql, /status='REQUESTED',payout_request_id=v_request_id/i);
  const minimum = await read('supabase/migrations/20261205090901_vet_payout_minimum_amount.sql');
  assert.match(minimum, /v_amount<10/i);
});

test('Paystack payout endpoint creates M-Pesa recipients server-side and restricts transfers to platform admins', async () => {
  const fn = await read('supabase/functions/vet-payouts/index.ts');
  assert.match(fn, /api\.paystack\.co\/transferrecipient/i);
  assert.match(fn, /bank_code: "MPESA"/i);
  assert.match(fn, /if \(defaultsError\) throw defaultsError/);
  assert.match(fn, /action === "list_banks"/);
  assert.match(fn, /currency=KES&type=kepss/);
  assert.match(fn, /action === "resolve_bank"/);
  assert.match(fn, /KE_ACCOUNT_NAME_RESOLUTION_UNAVAILABLE/);
  assert.equal(fn.includes("https://api.paystack.co/bank/resolve"), false);
  assert.match(fn, /action === "save_bank"/);
  assert.match(fn, /type: "kepss"/);
  assert.match(fn, /recipient_code: recipient\.data\.recipient_code/i);
  assert.match(fn, /is_platform_super_admin/i);
  assert.match(fn, /api\.paystack\.co\/transfer/i);
  assert.match(fn, /api\.paystack\.co\/transfer\/finalize_transfer/i);
  assert.match(fn, /action === "verify_request"/);
  assert.match(fn, /api\.paystack\.co\/transfer\/verify/);
  assert.doesNotMatch(fn, /console\.log\([^)]*phone/i);
});

test('Paystack transfer webhooks alone mark vet payouts paid and failures release ledger for retry', async () => {
  const webhook = await read('supabase/functions/paystack-webhook/index.ts');
  const sql = await read('supabase/migrations/20261205090628_vet_payout_transfer_final_state_guards.sql');
  const raceGuard = await read('supabase/migrations/20261205090736_vet_payout_ignore_late_failure.sql');
  assert.match(webhook, /transfer\.success/);
  assert.match(webhook, /transfer\.failed/);
  assert.match(webhook, /transfer\.reversed/);
  assert.match(webhook, /finalize_vet_payout_transfer/);
  assert.match(webhook, /transfer\.amount/);
  assert.match(webhook, /reconciliation_required/);
  assert.match(sql, /p_status='PAID'/i);
  assert.match(sql, /status='AVAILABLE',payout_request_id=NULL/i);
  assert.match(raceGuard, /v_request\.status='PAID' AND p_status IN\('PROCESSING','FAILED'\)/i);
  assert.match(sql, /v_request\.status='PAID' AND p_status='PROCESSING'/i);
});

test('vet earnings UI supports M-Pesa destination, earnings breakdown and payout request', async () => {
  const page = await read('app/app/vet/earnings/page.tsx');
  const admin = await read('app/app/vet/admin/payout-requests/page.tsx');
  const workspace = await read('app/app/vet/page.tsx');
  assert.match(page, /Gross billed/);
  assert.match(page, /DairiQ commission/);
  assert.match(page, /Available to withdraw/);
  assert.match(page, /save_mpesa/);
  assert.match(page, /request_vet_payout/);
  assert.match(page, /processing fee/);
  assert.match(page, /estimatedNetPayout/);
  assert.match(admin, /Paystack fee/);
  assert.match(page, /Bank account/);
  assert.match(page, /Account holder name/);
  assert.match(page, /bankAccountHolderName/);
  assert.match(page, /save_bank/);
  assert.doesNotMatch(page, />\s*Verify account\s*</i);
  assert.doesNotMatch(page, /resolve_bank/);
  const billing = await read('app/app/vet/admin/billing/page.tsx');
  assert.match(billing, /payout_fee_up_to_1500/);
  assert.match(billing, /update_vet_payout_fee_settings/);
  assert.match(billing, /bank_payout_fee_up_to_10000/);
  assert.match(billing, /update_vet_bank_payout_fee_settings/);
  assert.match(page, /payout history/i);
  assert.match(admin, /process_request/);
  assert.match(admin, /DairiQ commission retained/);
  assert.match(admin, /Configure the commission rate/);
  assert.match(admin, /finalize_otp/);
  assert.match(admin, /Check status/);
  assert.match(workspace, /app\/vet\/earnings/);
});
test("Kenyan bank payouts use Paystack KEPSS recipients and separate fee settings", async () => {
  const destinationMigration = await read("supabase/migrations/20261205104822_vet_bank_payout_destinations.sql");
  const migration = await read("supabase/migrations/20261205105717_vet_paystack_withdrawal_fee_tiers.sql");
  assert.match(destinationMigration, /ADD COLUMN IF NOT EXISTS bank_code/i);
  assert.match(migration, /bank_payout_fee_up_to_10000/i);
  assert.match(migration, /payout_fee_up_to_1500=20/i);
  assert.match(migration, /payout_fee_up_to_20000=40/i);
  assert.match(migration, /payout_fee_above_20000=60/i);
  assert.match(migration, /update_vet_bank_payout_fee_settings/i);
  assert.match(migration, /v_account.method=.*BANK/i);
  assert.match(migration, /v_settings.bank_payout_fee_up_to_50000/i);
  assert.match(migration, /v_settings.bank_payout_fee_up_to_999999/i);
  assert.match(migration, /v_settings.bank_payout_fee_above_999999/i);
  const fn = await read("supabase/functions/vet-payouts/index.ts");
  assert.match(fn, /type: "kepss"/);
  assert.match(fn, /bank_code: bankCode/);
});

test('veterinarian directory view is RLS-invoker and read-only to authenticated users', async () => {
  const migration = await read('supabase/migrations/20261205111822_secure_veterinarian_directory_view_and_touch_trigger.sql');
  assert.match(migration, /WITH \(security_invoker = true\)/i);
  assert.match(migration, /REVOKE ALL ON TABLE public\.veterinarian_directory FROM PUBLIC, anon, authenticated/i);
  assert.match(migration, /GRANT SELECT ON TABLE public\.veterinarian_directory TO authenticated/i);
  assert.match(migration, /SET search_path = ''/i);
});
