/*
# Platform & Organisation Administration Layers

## Overview
Adds the two upper layers of the Dairiq SaaS hierarchy:
1. **Platform layer** — SUPER_ADMIN and platform roles manage the entire Dairiq platform
2. **Organisation layer** — ORG_OWNER manages their customer organisation with multiple farms

## New Tables
1. **platform_users** — Maps auth.users to platform roles (SUPER_ADMIN, PLATFORM_SUPPORT, etc.)
2. **organisations** — Customer business entity
3. **org_memberships** — Links users to organisations with org-level roles (ORG_OWNER, ORG_ADMIN)
4. **subscription_plans** — Database-driven plan definitions with jsonb entitlements
5. **org_subscriptions** — Organisation's current subscription
6. **platform_audit_log** — Separate audit domain for platform-level actions
7. **support_sessions** — Time-limited Super Admin access to customer farms

## Modified Tables
- **farms**: Added `org_id` column linking farms to organisations. Backfilled with auto-created orgs.

## Triggers
- `auto_provision_org_owner`: After org creation, assigns creator as ORG_OWNER
- `auto_create_org_for_farm`: If a farm is created without org_id, auto-create an org

## RLS
- organisations: visible to org members + platform admins
- org_memberships: managed by org owners/admins + platform admins
- subscription_plans: readable by all, managed by platform admins
- org_subscriptions: visible to org members + platform admins
- platform_audit_log: visible only to platform admins
- support_sessions: visible only to platform admins
- platform_users: visible only to platform admins

## Important Notes
1. Platform roles stored separately from farm roles — SUPER_ADMIN is NOT a FARM_OWNER
2. Existing farms backfilled with auto-created organisations and org_owner memberships
3. Signup flow creates organisation + farm + both memberships atomically via triggers
4. Platform audit completely separate from customer audit_log
*/

-- ============ platform_users (must exist before helper functions) ============
CREATE TABLE IF NOT EXISTS platform_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  platform_role text NOT NULL DEFAULT 'PLATFORM_SUPPORT',
  created_at timestamptz DEFAULT now()
);

ALTER TABLE platform_users ENABLE ROW LEVEL SECURITY;

-- ============ Helper functions ============
CREATE OR REPLACE FUNCTION is_platform_admin()
RETURNS boolean AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM platform_users
    WHERE platform_users.user_id = auth.uid()
    AND platform_users.platform_role IN ('SUPER_ADMIN', 'PLATFORM_SUPPORT', 'PLATFORM_BILLING', 'PLATFORM_OPERATIONS', 'PLATFORM_ANALYST')
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE FUNCTION user_has_org_access(check_org_id uuid)
RETURNS boolean AS $$
BEGIN
  IF is_platform_admin() THEN RETURN true; END IF;
  RETURN EXISTS (
    SELECT 1 FROM org_memberships om
    WHERE om.org_id = check_org_id
    AND om.user_id = auth.uid()
    AND om.status = 'ACTIVE'
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ============ platform_users RLS ============
DROP POLICY IF EXISTS "select_platform_users" ON platform_users;
CREATE POLICY "select_platform_users" ON platform_users FOR SELECT
  TO authenticated USING (is_platform_admin() OR user_id = auth.uid());

DROP POLICY IF EXISTS "insert_platform_users" ON platform_users;
CREATE POLICY "insert_platform_users" ON platform_users FOR INSERT
  TO authenticated WITH CHECK (is_platform_admin());

DROP POLICY IF EXISTS "update_platform_users" ON platform_users;
CREATE POLICY "update_platform_users" ON platform_users FOR UPDATE
  TO authenticated USING (is_platform_admin()) WITH CHECK (is_platform_admin());

DROP POLICY IF EXISTS "delete_platform_users" ON platform_users;
CREATE POLICY "delete_platform_users" ON platform_users FOR DELETE
  TO authenticated USING (is_platform_admin());

-- ============ organisations ============
CREATE TABLE IF NOT EXISTS organisations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'ACTIVE',
  country text DEFAULT '',
  currency text DEFAULT 'KES',
  created_at timestamptz DEFAULT now()
);

ALTER TABLE organisations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_organisations" ON organisations;
CREATE POLICY "select_organisations" ON organisations FOR SELECT
  TO authenticated USING (user_has_org_access(organisations.id));

DROP POLICY IF EXISTS "insert_organisations" ON organisations;
CREATE POLICY "insert_organisations" ON organisations FOR INSERT
  TO authenticated WITH CHECK (owner_user_id = auth.uid());

DROP POLICY IF EXISTS "update_organisations" ON organisations;
CREATE POLICY "update_organisations" ON organisations FOR UPDATE
  TO authenticated USING (user_has_org_access(organisations.id))
  WITH CHECK (user_has_org_access(organisations.id));

DROP POLICY IF EXISTS "delete_organisations" ON organisations;
CREATE POLICY "delete_organisations" ON organisations FOR DELETE
  TO authenticated USING (is_platform_admin());

-- ============ org_memberships ============
CREATE TABLE IF NOT EXISTS org_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'ORG_ADMIN',
  status text NOT NULL DEFAULT 'ACTIVE',
  created_at timestamptz DEFAULT now(),
  UNIQUE (org_id, user_id)
);

ALTER TABLE org_memberships ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_org_memberships" ON org_memberships;
CREATE POLICY "select_org_memberships" ON org_memberships FOR SELECT
  TO authenticated USING (
    user_id = auth.uid()
    OR user_has_org_access(org_memberships.org_id)
  );

DROP POLICY IF EXISTS "insert_org_memberships" ON org_memberships;
CREATE POLICY "insert_org_memberships" ON org_memberships FOR INSERT
  TO authenticated WITH CHECK (user_has_org_access(org_memberships.org_id));

DROP POLICY IF EXISTS "update_org_memberships" ON org_memberships;
CREATE POLICY "update_org_memberships" ON org_memberships FOR UPDATE
  TO authenticated USING (user_has_org_access(org_memberships.org_id))
  WITH CHECK (user_has_org_access(org_memberships.org_id));

DROP POLICY IF EXISTS "delete_org_memberships" ON org_memberships;
CREATE POLICY "delete_org_memberships" ON org_memberships FOR DELETE
  TO authenticated USING (user_has_org_access(org_memberships.org_id));

-- ============ subscription_plans ============
CREATE TABLE IF NOT EXISTS subscription_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text DEFAULT '',
  monthly_price numeric DEFAULT 0,
  annual_price numeric DEFAULT 0,
  currency text DEFAULT 'KES',
  is_active boolean DEFAULT true,
  entitlements jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE subscription_plans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_plans" ON subscription_plans;
CREATE POLICY "select_plans" ON subscription_plans FOR SELECT
  TO authenticated USING (true);

DROP POLICY IF EXISTS "insert_plans" ON subscription_plans;
CREATE POLICY "insert_plans" ON subscription_plans FOR INSERT
  TO authenticated WITH CHECK (is_platform_admin());

DROP POLICY IF EXISTS "update_plans" ON subscription_plans;
CREATE POLICY "update_plans" ON subscription_plans FOR UPDATE
  TO authenticated USING (is_platform_admin()) WITH CHECK (is_platform_admin());

DROP POLICY IF EXISTS "delete_plans" ON subscription_plans;
CREATE POLICY "delete_plans" ON subscription_plans FOR DELETE
  TO authenticated USING (is_platform_admin());

-- ============ org_subscriptions ============
CREATE TABLE IF NOT EXISTS org_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL UNIQUE REFERENCES organisations(id) ON DELETE CASCADE,
  plan_id uuid REFERENCES subscription_plans(id),
  status text NOT NULL DEFAULT 'TRIAL',
  billing_cycle text DEFAULT 'monthly',
  started_at timestamptz DEFAULT now(),
  renews_at timestamptz,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE org_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_subscriptions" ON org_subscriptions;
CREATE POLICY "select_subscriptions" ON org_subscriptions FOR SELECT
  TO authenticated USING (user_has_org_access(org_subscriptions.org_id));

DROP POLICY IF EXISTS "insert_subscriptions" ON org_subscriptions;
CREATE POLICY "insert_subscriptions" ON org_subscriptions FOR INSERT
  TO authenticated WITH CHECK (is_platform_admin());

DROP POLICY IF EXISTS "update_subscriptions" ON org_subscriptions;
CREATE POLICY "update_subscriptions" ON org_subscriptions FOR UPDATE
  TO authenticated USING (is_platform_admin()) WITH CHECK (is_platform_admin());

DROP POLICY IF EXISTS "delete_subscriptions" ON org_subscriptions;
CREATE POLICY "delete_subscriptions" ON org_subscriptions FOR DELETE
  TO authenticated USING (is_platform_admin());

-- ============ platform_audit_log ============
CREATE TABLE IF NOT EXISTS platform_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  action text NOT NULL,
  entity_type text,
  entity_id uuid,
  previous_value jsonb,
  new_value jsonb,
  reason text DEFAULT '',
  created_at timestamptz DEFAULT now()
);

ALTER TABLE platform_audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_platform_audit" ON platform_audit_log;
CREATE POLICY "select_platform_audit" ON platform_audit_log FOR SELECT
  TO authenticated USING (is_platform_admin());

DROP POLICY IF EXISTS "insert_platform_audit" ON platform_audit_log;
CREATE POLICY "insert_platform_audit" ON platform_audit_log FOR INSERT
  TO authenticated WITH CHECK (is_platform_admin());

DROP POLICY IF EXISTS "update_platform_audit" ON platform_audit_log;
CREATE POLICY "update_platform_audit" ON platform_audit_log FOR UPDATE
  TO authenticated USING (is_platform_admin()) WITH CHECK (is_platform_admin());

DROP POLICY IF EXISTS "delete_platform_audit" ON platform_audit_log;
CREATE POLICY "delete_platform_audit" ON platform_audit_log FOR DELETE
  TO authenticated USING (is_platform_admin());

-- ============ support_sessions ============
CREATE TABLE IF NOT EXISTS support_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  farm_id uuid REFERENCES farms(id) ON DELETE CASCADE,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'ACTIVE',
  started_at timestamptz DEFAULT now(),
  expires_at timestamptz NOT NULL,
  ended_at timestamptz,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE support_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_support_sessions" ON support_sessions;
CREATE POLICY "select_support_sessions" ON support_sessions FOR SELECT
  TO authenticated USING (is_platform_admin());

DROP POLICY IF EXISTS "insert_support_sessions" ON support_sessions;
CREATE POLICY "insert_support_sessions" ON support_sessions FOR INSERT
  TO authenticated WITH CHECK (is_platform_admin());

DROP POLICY IF EXISTS "update_support_sessions" ON support_sessions;
CREATE POLICY "update_support_sessions" ON support_sessions FOR UPDATE
  TO authenticated USING (is_platform_admin()) WITH CHECK (is_platform_admin());

DROP POLICY IF EXISTS "delete_support_sessions" ON support_sessions;
CREATE POLICY "delete_support_sessions" ON support_sessions FOR DELETE
  TO authenticated USING (is_platform_admin());

-- ============ Add org_id to farms ============
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'farms' AND column_name = 'org_id') THEN
    ALTER TABLE farms ADD COLUMN org_id uuid REFERENCES organisations(id) ON DELETE SET NULL;
  END IF;
END $$;

-- ============ Default subscription plans ============
INSERT INTO subscription_plans (name, description, monthly_price, annual_price, currency, entitlements)
VALUES
  ('Starter', 'Free plan for small farms', 0, 0, 'KES',
    '{"max_animals": {"limit": 10, "unit": "animals", "period": "MONTH", "enabled": true}, "ai_assistant": {"limit": 50, "unit": "requests", "period": "MONTH", "enabled": true}}'::jsonb),
  ('Professional', 'For growing dairy operations', 2500, 25000, 'KES',
    '{"max_animals": {"limit": 500, "unit": "animals", "period": "MONTH", "enabled": true}, "ai_assistant": {"limit": 1000, "unit": "requests", "period": "MONTH", "enabled": true}, "advanced_reports": {"limit": -1, "unit": "unlimited", "period": "MONTH", "enabled": true}}'::jsonb),
  ('Enterprise', 'For large multi-farm operations', 10000, 100000, 'KES',
    '{"max_animals": {"limit": -1, "unit": "unlimited", "period": "MONTH", "enabled": true}, "ai_assistant": {"limit": -1, "unit": "unlimited", "period": "MONTH", "enabled": true}, "advanced_reports": {"limit": -1, "unit": "unlimited", "period": "MONTH", "enabled": true}, "multi_farm": {"limit": -1, "unit": "unlimited", "period": "MONTH", "enabled": true}}'::jsonb)
ON CONFLICT DO NOTHING;

-- ============ Triggers ============

-- Auto-provision ORG_OWNER when an org is created
CREATE OR REPLACE FUNCTION auto_provision_org_owner()
RETURNS trigger AS $$
BEGIN
  INSERT INTO org_memberships (org_id, user_id, role, status)
  VALUES (NEW.id, NEW.owner_user_id, 'ORG_OWNER', 'ACTIVE')
  ON CONFLICT (org_id, user_id) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_auto_provision_org_owner ON organisations;
CREATE TRIGGER trg_auto_provision_org_owner AFTER INSERT ON organisations
  FOR EACH ROW EXECUTE FUNCTION auto_provision_org_owner();

-- Auto-create org when a farm is created without org_id
CREATE OR REPLACE FUNCTION auto_create_org_for_farm()
RETURNS trigger AS $$
DECLARE
  new_org_id uuid;
BEGIN
  IF NEW.org_id IS NULL THEN
    INSERT INTO organisations (name, owner_user_id, country, currency)
    VALUES (NEW.name || ' Organisation', NEW.user_id, NEW.country, NEW.currency)
    RETURNING id INTO new_org_id;
    NEW.org_id := new_org_id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_auto_create_org_for_farm ON farms;
CREATE TRIGGER trg_auto_create_org_for_farm BEFORE INSERT ON farms
  FOR EACH ROW EXECUTE FUNCTION auto_create_org_for_farm();

-- ============ Backfill existing farms with organisations ============
DO $$
DECLARE
  farm_rec RECORD;
  new_org_id uuid;
BEGIN
  FOR farm_rec IN SELECT f.id, f.name, f.user_id, f.country, f.currency FROM farms f WHERE f.org_id IS NULL LOOP
    INSERT INTO organisations (name, owner_user_id, country, currency)
    VALUES (farm_rec.name || ' Organisation', farm_rec.user_id, farm_rec.country, farm_rec.currency)
    RETURNING id INTO new_org_id;
    UPDATE farms SET org_id = new_org_id WHERE id = farm_rec.id;
  END LOOP;
END $$;

-- ============ Indexes ============
CREATE INDEX IF NOT EXISTS idx_organisations_owner ON organisations(owner_user_id);
CREATE INDEX IF NOT EXISTS idx_org_memberships_org ON org_memberships(org_id);
CREATE INDEX IF NOT EXISTS idx_org_memberships_user ON org_memberships(user_id);
CREATE INDEX IF NOT EXISTS idx_org_subscriptions_org ON org_subscriptions(org_id);
CREATE INDEX IF NOT EXISTS idx_platform_users_user ON platform_users(user_id);
CREATE INDEX IF NOT EXISTS idx_platform_audit_user ON platform_audit_log(user_id);
CREATE INDEX IF NOT EXISTS idx_support_sessions_platform_user ON support_sessions(platform_user_id);
CREATE INDEX IF NOT EXISTS idx_farms_org_id ON farms(org_id);
