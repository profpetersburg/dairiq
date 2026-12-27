import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = async (name) => readFile(new URL(`../../supabase/migrations/${name}`, import.meta.url), 'utf8');

const files = {
  security: '20261204120000_veterinary_phase0_security_hardening.sql',
  withdrawals: '20261204130000_veterinary_treatment_administration_withdrawals.sql',
  clinics: '20261204140000_veterinary_clinic_organisations.sql',
  consultation: '20261204150000_vet_consultation_rpc_admin_based_withdrawals.sql',
  animalRead: '20261204160000_veterinary_farm_animal_read_access.sql',
  accessScope: '20261204170000_veterinary_access_helper_self_scope.sql',
  commercial: '20261204180000_veterinary_commercial_foundation.sql',
  subscriptionPayments: '20261204190000_veterinary_subscription_payments.sql',
  billingAdmin: '20261204200000_veterinary_platform_billing_admin.sql',
};

test('veterinary migrations have balanced SQL dollar-quote delimiters', async () => {
  for (const name of Object.values(files)) {
    const sql = await migration(name);
    const delimiters = sql.match(/\$\$/g) ?? [];
    assert.equal(delimiters.length % 2, 0, `${name}: unbalanced $$ delimiters`);
    assert.doesNotMatch(sql, /\bAS\s+\$(?!\$)/, `${name}: malformed AS $ function delimiter`);
  }
});

test('clinical security migration protects audit logs and amendment history', async () => {
  const sql = await migration(files.security);
  assert.match(sql, /REVOKE INSERT, UPDATE, DELETE ON TABLE public\.vet_audit_logs FROM authenticated/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.vet_clinical_amendments/i);
  assert.match(sql, /length\(btrim\(reason\)\) >= 10/i);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.record_vet_clinical_amendment/i);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.record_vet_clinical_amendment[\s\S]*TO authenticated/i);
});

test('treatment administration uses farm-local dates and non-negative withdrawal periods', async () => {
  const sql = await migration(files.withdrawals);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'Africa\/Nairobi'/i);
  assert.match(sql, /withdrawal_days_milk >= 0/i);
  assert.match(sql, /withdrawal_days_meat >= 0/i);
  assert.match(sql, /p_administered_at AT TIME ZONE v_farm_timezone/i);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.record_treatment_administration/i);
  assert.match(sql, /REVOKE INSERT, UPDATE, DELETE ON TABLE public\.treatment_administrations FROM authenticated/i);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.record_treatment_administration[\s\S]*TO authenticated/i);
});

test('clinic membership migration blocks direct membership creation and ownership escalation', async () => {
  const sql = await migration(files.clinics);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.guard_vet_clinic_membership_changes[\s\S]*?AS \$\$/i);
  assert.match(sql, /CREATE TRIGGER trg_guard_vet_clinic_membership_changes/i);
  assert.match(sql, /WITH CHECK \(public\.is_platform_super_admin\(\)\)/i);
  assert.match(sql, /Only the clinic creator may establish the initial owner/i);
  assert.match(sql, /Only the clinic owner may assign or change clinic administrator roles/i);
  assert.match(sql, /Members may only mark their own membership as LEFT/i);
  assert.match(sql, /Clinic ownership cannot be changed through direct membership updates/i);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.create_vet_clinic/i);
});

test('consultation RPC validates payloads and scopes idempotent replay', async () => {
  const sql = await migration(files.consultation);
  assert.doesNotMatch(sql, /\s>>\s/, 'invalid PostgreSQL JSON operator found');
  assert.doesNotMatch(sql, /FOR v_diag, v_treat, v_vacc, v_proc, v_lab, v_follow IN/i);
  assert.match(sql, /Clinical record inputs must be JSON arrays/i);
  assert.match(sql, /JOIN vet_consultations vc ON vc\.id = i\.entity_id/i);
  assert.match(sql, /vc\.veterinarian_user_id = auth\.uid\(\)/i);
  assert.match(sql, /vet_has_farm_access\(vc\.farm_id\)/i);
  assert.match(sql, /p_completed_at > now\(\) \+ interval '5 minutes'/i);
});

test('clinic and clinical tables retain row-level security protections', async () => {
  const [security, clinic] = await Promise.all([migration(files.security), migration(files.clinics)]);
  for (const table of ['vet_clinics', 'vet_clinic_memberships', 'vet_clinic_branches']) {
    assert.match(clinic, new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY`, 'i'));
  }
  assert.match(security, /ALTER TABLE public\.vet_clinical_amendments ENABLE ROW LEVEL SECURITY/i);
  assert.match(clinic, /CREATE POLICY vet_clinic_memberships_select_member/i);
  assert.match(clinic, /CREATE POLICY vet_clinic_memberships_update_admin/i);
});


test('appointed veterinarian access to legacy animal and health data is read-only', async () => {
  const sql = await migration(files.animalRead);
  assert.match(sql, /CREATE POLICY vet_select_appointed_farm_animals[\s\S]*?ON public\.animals[\s\S]*?FOR SELECT/i);
  assert.match(sql, /CREATE POLICY vet_select_appointed_farm_health_events[\s\S]*?ON public\.health_events[\s\S]*?FOR SELECT/i);
  assert.match(sql, /public\.vet_has_farm_access\(farm_id, auth\.uid\(\)\)/i);
  assert.doesNotMatch(sql, /CREATE POLICY[\s\S]*?ON public\.animals[\s\S]*?FOR (INSERT|UPDATE|DELETE)/i);
  assert.doesNotMatch(sql, /CREATE POLICY[\s\S]*?ON public\.health_events[\s\S]*?FOR (INSERT|UPDATE|DELETE)/i);
});


test('farm access helper prevents cross-user access probing', async () => {
  const sql = await migration(files.accessScope);
  assert.match(sql, /p_user_id IS NOT NULL[\s\S]*?p_user_id <> v_actor[\s\S]*?is_platform_super_admin/i);
  assert.match(sql, /REVOKE EXECUTE ON FUNCTION public\.vet_has_farm_access\(uuid, uuid\) FROM PUBLIC, anon/i);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.vet_has_farm_access\(uuid, uuid\) TO authenticated/i);
});


test('veterinary commercial schema snapshots configurable pricing and protects money movement', async () => {
  const sql = await migration(files.commercial);
  for (const table of [
    'vet_platform_settings',
    'vet_billing_accounts',
    'vet_subscriptions',
    'vet_consultation_invoices',
    'vet_payment_transactions',
    'vet_payout_ledger',
  ]) assert.match(sql, new RegExp('CREATE TABLE IF NOT EXISTS public\\.' + table, 'i'));
  assert.match(sql, /consultation_commission_percent numeric[\s\S]*?BETWEEN 0 AND 100/i);
  assert.ok(sql.includes('gross_amount = platform_commission + vet_net_amount'));

  assert.match(sql, /provider_reference text NOT NULL UNIQUE/i);
  assert.ok(sql.includes('REVOKE ALL ON public.vet_platform_settings, public.vet_billing_accounts'));
  assert.ok(sql.includes('FROM anon, authenticated'));

  assert.match(sql, /CREATE POLICY vet_invoices_read_parties/i);
  assert.match(sql, /CREATE POLICY vet_payouts_read_vet_or_admin/i);
  assert.doesNotMatch(sql, /CREATE POLICY[^;]*FOR (INSERT|UPDATE|DELETE)/i);
});


test('AI veterinary summary is evidence-led and includes clinical safeguards', async () => {
  const source = await readFile(new URL('../../supabase/functions/farmer-assistant/analysis.ts', import.meta.url), 'utf8');
  const core = await readFile(new URL('../../supabase/functions/farmer-assistant/core.ts', import.meta.url), 'utf8');
  const ui = await readFile(new URL('../../app/app/ai/page.tsx', import.meta.url), 'utf8');
  assert.match(source, /animal_diagnoses/);
  assert.match(source, /animal_withdrawal_periods/);
  assert.match(source, /animal_health_followups/);
  assert.match(core, /make\('health','last90'\)/);
  assert.match(source, /not a veterinary diagnosis/i);
  assert.match(source, /Review repeated cases, overdue follow-ups and withdrawal restrictions with your appointed veterinarian/i);
  assert.match(ui, /functions\.invoke\('farmer-assistant'/);
});


test('Paystack veterinary checkout and webhook use server-verified invoice amounts', async () => {
  const checkout = await readFile(new URL('../../supabase/functions/vet-paystack-checkout/index.ts', import.meta.url), 'utf8');
  const webhook = await readFile(new URL('../../supabase/functions/paystack-webhook/index.ts', import.meta.url), 'utf8');
  const sql = await migration(files.commercial);
  assert.match(checkout, /auth\.getUser\(\)/);
  assert.match(checkout, /farm_memberships/);
  assert.match(checkout, /gross_amount/);
  assert.match(checkout, /Math\.round\(amount \* 100\)/);
  assert.match(checkout, /kind: "vet_consultation"/);
  assert.ok(webhook.includes('metadata?.kind === "vet_consultation"'));
  assert.match(webhook, /processVetConsultationEvent/);
  assert.match(webhook, /confirm_vet_consultation_payment/);
  assert.match(sql, /REVOKE EXECUTE ON FUNCTION public\.confirm_vet_consultation_payment[\s\S]*FROM PUBLIC, anon, authenticated/i);
});


test('veterinary subscription payment lifecycle is service-role-only and idempotent', async () => {
  const sql = await migration(files.subscriptionPayments);
  const checkout = await readFile(new URL('../../supabase/functions/vet-subscription-checkout/index.ts', import.meta.url), 'utf8');
  const webhook = await readFile(new URL('../../supabase/functions/paystack-webhook/index.ts', import.meta.url), 'utf8');
  const billingPage = await readFile(new URL('../../app/app/vet/billing/page.tsx', import.meta.url), 'utf8');

  assert.match(sql, /uq_vet_payment_one_pending_subscription/);
  assert.match(sql, /confirm_vet_subscription_payment/);
  assert.match(sql, /SET status = 'ACTIVE'/);
  assert.match(sql, /paid_through_at = v_period_end/);
  assert.match(sql, /REVOKE EXECUTE ON FUNCTION public\.confirm_vet_subscription_payment[\s\S]*FROM PUBLIC, anon, authenticated/i);
  assert.match(checkout, /auth\.getUser\(\)/);
  assert.match(checkout, /verification_status.*APPROVED/);
  assert.match(checkout, /vet_clinic_memberships/);
  assert.match(checkout, /kind: "vet_subscription"/);
  assert.match(webhook, /kind === "vet_subscription"/);
  assert.match(webhook, /confirm_vet_subscription_payment/);
  assert.match(billingPage, /vet-subscription-checkout/);
  assert.match(billingPage, /Your subscription activates only after the payment provider confirms the payment/);
  assert.match(billingPage, /Subscription payment history/);
  assert.match(billingPage, /vet_payment_transactions/);
});


test('veterinary platform pricing changes are restricted to platform superadmins', async () => {
  const sql = await migration(files.billingAdmin);
  const page = await readFile(new URL('../../app/app/vet/admin/billing/page.tsx', import.meta.url), 'utf8');
  assert.match(sql, /NOT public\.is_platform_super_admin\(\)/);
  assert.match(sql, /REVOKE EXECUTE ON FUNCTION public\.update_vet_platform_settings[\s\S]*FROM PUBLIC, anon/i);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.update_vet_platform_settings[\s\S]*TO authenticated/i);
  assert.match(page, /supabase\.rpc\('is_platform_super_admin'\)/);
  assert.match(page, /update_vet_platform_settings/);
  assert.match(page, /consultation_commission_percent/);
});
