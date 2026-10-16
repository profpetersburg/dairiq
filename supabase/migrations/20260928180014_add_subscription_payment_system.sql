/*
# Subscription & Payment System

## Changes
1. Add trial tracking columns to org_subscriptions (trial_started_at, trial_ends_at)
2. Add payments table for M-Pesa and card payment records
3. Add auto-expire trial function + scheduled task
4. Allow org owners to update their own subscription (not just platform admins)
5. Add payment_methods enum
*/

-- ============ Add trial tracking to org_subscriptions ============
ALTER TABLE org_subscriptions ADD COLUMN IF NOT EXISTS trial_started_at timestamptz;
ALTER TABLE org_subscriptions ADD COLUMN IF NOT EXISTS trial_ends_at timestamptz;
ALTER TABLE org_subscriptions ADD COLUMN IF NOT EXISTS payment_method text;
ALTER TABLE org_subscriptions ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;

-- ============ Backfill trial periods for existing TRIAL subscriptions ============
UPDATE org_subscriptions
SET trial_started_at = started_at,
    trial_ends_at = started_at + interval '14 days'
WHERE status = 'TRIAL' AND trial_started_at IS NULL;

-- ============ payments table ============
CREATE TABLE IF NOT EXISTS payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  subscription_id uuid REFERENCES org_subscriptions(id) ON DELETE SET NULL,
  amount numeric NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'KES',
  payment_method text NOT NULL,
  provider text,
  provider_ref text,
  phone text,
  status text NOT NULL DEFAULT 'PENDING',
  billing_cycle text DEFAULT 'monthly',
  plan_id uuid REFERENCES subscription_plans(id),
  failure_reason text,
  created_at timestamptz DEFAULT now(),
  completed_at timestamptz
);

ALTER TABLE payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_payments" ON payments;
CREATE POLICY "select_payments" ON payments FOR SELECT
  TO authenticated USING (user_has_org_access(payments.org_id));

DROP POLICY IF EXISTS "insert_payments" ON payments;
CREATE POLICY "insert_payments" ON payments FOR INSERT
  TO authenticated WITH CHECK (user_has_org_access(payments.org_id));

DROP POLICY IF EXISTS "update_payments" ON payments;
CREATE POLICY "update_payments" ON payments FOR UPDATE
  TO authenticated USING (
    is_platform_admin()
    OR user_has_org_access(payments.org_id)
  ) WITH CHECK (
    is_platform_admin()
    OR user_has_org_access(payments.org_id)
  );

DROP POLICY IF EXISTS "delete_payments" ON payments;
CREATE POLICY "delete_payments" ON payments FOR DELETE
  TO authenticated USING (is_platform_admin());

CREATE INDEX IF NOT EXISTS idx_payments_org ON payments(org_id);
CREATE INDEX IF NOT EXISTS idx_payments_status ON payments(status);
CREATE INDEX IF NOT EXISTS idx_payments_provider_ref ON payments(provider_ref);

-- ============ Allow org owners to update their subscription ============
-- Drop the restrictive update policy and allow org members to update
DROP POLICY IF EXISTS "update_subscriptions" ON org_subscriptions;
CREATE POLICY "update_subscriptions" ON org_subscriptions FOR UPDATE
  TO authenticated USING (
    is_platform_admin()
    OR user_has_org_access(org_subscriptions.org_id)
  ) WITH CHECK (
    is_platform_admin()
    OR user_has_org_access(org_subscriptions.org_id)
  );

-- Allow org owners to insert their own subscription
DROP POLICY IF EXISTS "insert_subscriptions" ON org_subscriptions;
CREATE POLICY "insert_subscriptions" ON org_subscriptions FOR INSERT
  TO authenticated WITH CHECK (
    is_platform_admin()
    OR user_has_org_access(org_subscriptions.org_id)
  );

-- ============ Auto-create trial subscription when org is created ============
CREATE OR REPLACE FUNCTION auto_create_trial_subscription()
RETURNS trigger AS $$
DECLARE
  starter_plan_id uuid;
BEGIN
  SELECT id INTO starter_plan_id FROM subscription_plans WHERE name = 'Starter' LIMIT 1;
  INSERT INTO org_subscriptions (org_id, plan_id, status, billing_cycle, started_at, trial_started_at, trial_ends_at)
  VALUES (NEW.id, starter_plan_id, 'TRIAL', 'monthly', now(), now(), now() + interval '14 days')
  ON CONFLICT (org_id) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_auto_create_trial ON organisations;
CREATE TRIGGER trg_auto_create_trial AFTER INSERT ON organisations
  FOR EACH ROW EXECUTE FUNCTION auto_create_trial_subscription();

-- ============ Backfill subscriptions for orgs without one ============
INSERT INTO org_subscriptions (org_id, plan_id, status, billing_cycle, started_at, trial_started_at, trial_ends_at)
SELECT o.id, sp.id, 'TRIAL', 'monthly', o.created_at, o.created_at, o.created_at + interval '14 days'
FROM organisations o
CROSS JOIN (SELECT id FROM subscription_plans WHERE name = 'Starter' LIMIT 1) sp
WHERE NOT EXISTS (SELECT 1 FROM org_subscriptions os WHERE os.org_id = o.id)
ON CONFLICT DO NOTHING;

-- ============ Function to expire trials ============
CREATE OR REPLACE FUNCTION expire_trials()
RETURNS integer AS $$
DECLARE
  expired_count integer;
BEGIN
  UPDATE org_subscriptions
  SET status = 'EXPIRED'
  WHERE status = 'TRIAL'
    AND trial_ends_at < now();
  GET DIAGNOSTICS expired_count = ROW_COUNT;
  RETURN expired_count;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ============ Function to activate subscription after payment ============
CREATE OR REPLACE FUNCTION activate_subscription(
  p_org_id uuid,
  p_plan_id uuid,
  p_billing_cycle text,
  p_payment_method text,
  p_amount numeric,
  p_currency text,
  p_provider_ref text DEFAULT NULL
)
RETURNS uuid AS $$
DECLARE
  sub_id uuid;
  new_renews_at timestamptz;
BEGIN
  IF p_billing_cycle = 'annual' THEN
    new_renews_at := now() + interval '1 year';
  ELSE
    new_renews_at := now() + interval '1 month';
  END IF;

  INSERT INTO org_subscriptions (org_id, plan_id, status, billing_cycle, started_at, renews_at, payment_method)
  VALUES (p_org_id, p_plan_id, 'ACTIVE', p_billing_cycle, now(), new_renews_at, p_payment_method)
  ON CONFLICT (org_id) DO UPDATE SET
    plan_id = EXCLUDED.plan_id,
    status = 'ACTIVE',
    billing_cycle = EXCLUDED.billing_cycle,
    renews_at = EXCLUDED.renews_at,
    payment_method = EXCLUDED.payment_method,
    cancelled_at = NULL
  RETURNING id INTO sub_id;

  INSERT INTO payments (org_id, subscription_id, amount, currency, payment_method, provider_ref, status, billing_cycle, plan_id, completed_at)
  VALUES (p_org_id, sub_id, p_amount, p_currency, p_payment_method, p_provider_ref, 'COMPLETED', p_billing_cycle, p_plan_id, now());

  RETURN sub_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ============ Grant execute to authenticated ============
GRANT EXECUTE ON FUNCTION expire_trials() TO authenticated;
GRANT EXECUTE ON FUNCTION activate_subscription(uuid, uuid, text, text, numeric, text, text) TO authenticated;
