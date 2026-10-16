/*
# Multi-Tenant Farm Membership & RBAC

## Overview
Transforms the farm access model from simple user_id ownership to a full
role-based membership system. Users can now be members of multiple farms
with different roles per farm.

## New Tables

1. **farm_memberships** — Links users to farms with a role.
   - `id`, `farm_id`, `user_id`, `role`, `status`, `invited_by`, `created_at`
   - Roles: FARM_OWNER, FARM_ADMIN, FARM_MANAGER, STAFF, VETERINARIAN, ACCOUNTANT
   - Statuses: ACTIVE, INVITED, SUSPENDED, DEACTIVATED
   - Unique constraint on (farm_id, user_id) — one membership per user per farm

2. **farm_invitations** — Pending invitations to join a farm.
   - `id`, `farm_id`, `email`, `role`, `invited_by`, `status`, `token`, `expires_at`, `created_at`
   - Token is a unique uuid for the invite link
   - Status: PENDING, ACCEPTED, EXPIRED, CANCELLED

## Modified Tables
- **farms**: `user_id` column retained for backward compatibility but now
  represents the original creator. Access is determined by farm_memberships.

## RLS Policy Changes
- All child table policies (animals, milk_records, etc.) updated to check
  farm_memberships instead of farms.user_id. A user with an ACTIVE membership
  in the farm can access that farm's data.
- farms table: users can SELECT/INSERT farms where they are the creator OR
  have an active membership.

## Triggers
- `auto_provision_farm_owner`: After a farm is created, automatically creates
  a FARM_OWNER membership for the creating user.
- `prevent_last_owner_removal`: Blocks deletion/suspension of the last
  FARM_OWNER membership in a farm.

## Important Notes
1. Existing farms get auto-provisioned with FARM_OWNER memberships for their
   creators via a one-time backfill in this migration.
2. The RLS policies now use farm_memberships for access control, meaning
   invited staff can access farm data without being the farm.user_id.
3. Owner protection is enforced at the DB level — the last active owner
   cannot be removed or suspended.
*/

-- ============ farm_memberships ============
CREATE TABLE IF NOT EXISTS farm_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'STAFF',
  status text NOT NULL DEFAULT 'ACTIVE',
  invited_by uuid REFERENCES auth.users(id),
  created_at timestamptz DEFAULT now(),
  UNIQUE (farm_id, user_id)
);

ALTER TABLE farm_memberships ENABLE ROW LEVEL SECURITY;

-- Users can see memberships for farms they have access to
DROP POLICY IF EXISTS "select_own_memberships" ON farm_memberships;
CREATE POLICY "select_own_memberships" ON farm_memberships FOR SELECT
  TO authenticated USING (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM farm_memberships fm2
      WHERE fm2.farm_id = farm_memberships.farm_id
      AND fm2.user_id = auth.uid()
      AND fm2.status = 'ACTIVE'
    )
  );

-- Users can insert memberships for farms where they are owner/admin
DROP POLICY IF EXISTS "insert_own_memberships" ON farm_memberships;
CREATE POLICY "insert_own_memberships" ON farm_memberships FOR INSERT
  TO authenticated WITH CHECK (
    EXISTS (
      SELECT 1 FROM farm_memberships fm2
      WHERE fm2.farm_id = farm_memberships.farm_id
      AND fm2.user_id = auth.uid()
      AND fm2.role IN ('FARM_OWNER', 'FARM_ADMIN')
      AND fm2.status = 'ACTIVE'
    )
  );

-- Users can update memberships for farms where they are owner/admin
DROP POLICY IF EXISTS "update_own_memberships" ON farm_memberships;
CREATE POLICY "update_own_memberships" ON farm_memberships FOR UPDATE
  TO authenticated USING (
    EXISTS (
      SELECT 1 FROM farm_memberships fm2
      WHERE fm2.farm_id = farm_memberships.farm_id
      AND fm2.user_id = auth.uid()
      AND fm2.role IN ('FARM_OWNER', 'FARM_ADMIN')
      AND fm2.status = 'ACTIVE'
    )
  ) WITH CHECK (
    EXISTS (
      SELECT 1 FROM farm_memberships fm2
      WHERE fm2.farm_id = farm_memberships.farm_id
      AND fm2.user_id = auth.uid()
      AND fm2.role IN ('FARM_OWNER', 'FARM_ADMIN')
      AND fm2.status = 'ACTIVE'
    )
  );

-- Users can delete memberships for farms where they are owner/admin
DROP POLICY IF EXISTS "delete_own_memberships" ON farm_memberships;
CREATE POLICY "delete_own_memberships" ON farm_memberships FOR DELETE
  TO authenticated USING (
    EXISTS (
      SELECT 1 FROM farm_memberships fm2
      WHERE fm2.farm_id = farm_memberships.farm_id
      AND fm2.user_id = auth.uid()
      AND fm2.role IN ('FARM_OWNER', 'FARM_ADMIN')
      AND fm2.status = 'ACTIVE'
    )
  );

-- ============ farm_invitations ============
CREATE TABLE IF NOT EXISTS farm_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  email text NOT NULL,
  role text NOT NULL DEFAULT 'STAFF',
  invited_by uuid REFERENCES auth.users(id),
  status text NOT NULL DEFAULT 'PENDING',
  token uuid NOT NULL DEFAULT gen_random_uuid(),
  expires_at timestamptz DEFAULT now() + interval '7 days',
  created_at timestamptz DEFAULT now()
);

ALTER TABLE farm_invitations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_invitations" ON farm_invitations;
CREATE POLICY "select_own_invitations" ON farm_invitations FOR SELECT
  TO authenticated USING (
    EXISTS (
      SELECT 1 FROM farm_memberships fm
      WHERE fm.farm_id = farm_invitations.farm_id
      AND fm.user_id = auth.uid()
      AND fm.role IN ('FARM_OWNER', 'FARM_ADMIN')
      AND fm.status = 'ACTIVE'
    )
  );

DROP POLICY IF EXISTS "insert_own_invitations" ON farm_invitations;
CREATE POLICY "insert_own_invitations" ON farm_invitations FOR INSERT
  TO authenticated WITH CHECK (
    EXISTS (
      SELECT 1 FROM farm_memberships fm
      WHERE fm.farm_id = farm_invitations.farm_id
      AND fm.user_id = auth.uid()
      AND fm.role IN ('FARM_OWNER', 'FARM_ADMIN')
      AND fm.status = 'ACTIVE'
    )
  );

DROP POLICY IF EXISTS "update_own_invitations" ON farm_invitations;
CREATE POLICY "update_own_invitations" ON farm_invitations FOR UPDATE
  TO authenticated USING (
    EXISTS (
      SELECT 1 FROM farm_memberships fm
      WHERE fm.farm_id = farm_invitations.farm_id
      AND fm.user_id = auth.uid()
      AND fm.role IN ('FARM_OWNER', 'FARM_ADMIN')
      AND fm.status = 'ACTIVE'
    )
  ) WITH CHECK (
    EXISTS (
      SELECT 1 FROM farm_memberships fm
      WHERE fm.farm_id = farm_invitations.farm_id
      AND fm.user_id = auth.uid()
      AND fm.role IN ('FARM_OWNER', 'FARM_ADMIN')
      AND fm.status = 'ACTIVE'
    )
  );

DROP POLICY IF EXISTS "delete_own_invitations" ON farm_invitations;
CREATE POLICY "delete_own_invitations" ON farm_invitations FOR DELETE
  TO authenticated USING (
    EXISTS (
      SELECT 1 FROM farm_memberships fm
      WHERE fm.farm_id = farm_invitations.farm_id
      AND fm.user_id = auth.uid()
      AND fm.role IN ('FARM_OWNER', 'FARM_ADMIN')
      AND fm.status = 'ACTIVE'
    )
  );

-- ============ Update farms RLS to allow membership-based access ============
DROP POLICY IF EXISTS "select_own_farms" ON farms;
CREATE POLICY "select_own_farms" ON farms FOR SELECT
  TO authenticated USING (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM farm_memberships fm
      WHERE fm.farm_id = farms.id
      AND fm.user_id = auth.uid()
      AND fm.status = 'ACTIVE'
    )
  );

DROP POLICY IF EXISTS "insert_own_farms" ON farms;
CREATE POLICY "insert_own_farms" ON farms FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_farms" ON farms;
CREATE POLICY "update_own_farms" ON farms FOR UPDATE
  TO authenticated USING (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM farm_memberships fm
      WHERE fm.farm_id = farms.id
      AND fm.user_id = auth.uid()
      AND fm.role IN ('FARM_OWNER', 'FARM_ADMIN')
      AND fm.status = 'ACTIVE'
    )
  ) WITH CHECK (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM farm_memberships fm
      WHERE fm.farm_id = farms.id
      AND fm.user_id = auth.uid()
      AND fm.role IN ('FARM_OWNER', 'FARM_ADMIN')
      AND fm.status = 'ACTIVE'
    )
  );

DROP POLICY IF EXISTS "delete_own_farms" ON farms;
CREATE POLICY "delete_own_farms" ON farms FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

-- ============ Update child table RLS to use memberships ============

-- Helper function: check if current user has active membership in a farm
CREATE OR REPLACE FUNCTION user_has_farm_access(check_farm_id uuid)
RETURNS boolean AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM farm_memberships fm
    WHERE fm.farm_id = check_farm_id
    AND fm.user_id = auth.uid()
    AND fm.status = 'ACTIVE'
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Animals
DROP POLICY IF EXISTS "select_own_animals" ON animals;
CREATE POLICY "select_own_animals" ON animals FOR SELECT
  TO authenticated USING (user_has_farm_access(animals.farm_id));

DROP POLICY IF EXISTS "insert_own_animals" ON animals;
CREATE POLICY "insert_own_animals" ON animals FOR INSERT
  TO authenticated WITH CHECK (user_has_farm_access(animals.farm_id));

DROP POLICY IF EXISTS "update_own_animals" ON animals;
CREATE POLICY "update_own_animals" ON animals FOR UPDATE
  TO authenticated USING (user_has_farm_access(animals.farm_id))
  WITH CHECK (user_has_farm_access(animals.farm_id));

DROP POLICY IF EXISTS "delete_own_animals" ON animals;
CREATE POLICY "delete_own_animals" ON animals FOR DELETE
  TO authenticated USING (user_has_farm_access(animals.farm_id));

-- Milk records
DROP POLICY IF EXISTS "select_own_milk" ON milk_records;
CREATE POLICY "select_own_milk" ON milk_records FOR SELECT
  TO authenticated USING (user_has_farm_access(milk_records.farm_id));

DROP POLICY IF EXISTS "insert_own_milk" ON milk_records;
CREATE POLICY "insert_own_milk" ON milk_records FOR INSERT
  TO authenticated WITH CHECK (user_has_farm_access(milk_records.farm_id));

DROP POLICY IF EXISTS "update_own_milk" ON milk_records;
CREATE POLICY "update_own_milk" ON milk_records FOR UPDATE
  TO authenticated USING (user_has_farm_access(milk_records.farm_id))
  WITH CHECK (user_has_farm_access(milk_records.farm_id));

DROP POLICY IF EXISTS "delete_own_milk" ON milk_records;
CREATE POLICY "delete_own_milk" ON milk_records FOR DELETE
  TO authenticated USING (user_has_farm_access(milk_records.farm_id));

-- Health events
DROP POLICY IF EXISTS "select_own_health" ON health_events;
CREATE POLICY "select_own_health" ON health_events FOR SELECT
  TO authenticated USING (user_has_farm_access(health_events.farm_id));

DROP POLICY IF EXISTS "insert_own_health" ON health_events;
CREATE POLICY "insert_own_health" ON health_events FOR INSERT
  TO authenticated WITH CHECK (user_has_farm_access(health_events.farm_id));

DROP POLICY IF EXISTS "update_own_health" ON health_events;
CREATE POLICY "update_own_health" ON health_events FOR UPDATE
  TO authenticated USING (user_has_farm_access(health_events.farm_id))
  WITH CHECK (user_has_farm_access(health_events.farm_id));

DROP POLICY IF EXISTS "delete_own_health" ON health_events;
CREATE POLICY "delete_own_health" ON health_events FOR DELETE
  TO authenticated USING (user_has_farm_access(health_events.farm_id));

-- Breeding events
DROP POLICY IF EXISTS "select_own_breeding" ON breeding_events;
CREATE POLICY "select_own_breeding" ON breeding_events FOR SELECT
  TO authenticated USING (user_has_farm_access(breeding_events.farm_id));

DROP POLICY IF EXISTS "insert_own_breeding" ON breeding_events;
CREATE POLICY "insert_own_breeding" ON breeding_events FOR INSERT
  TO authenticated WITH CHECK (user_has_farm_access(breeding_events.farm_id));

DROP POLICY IF EXISTS "update_own_breeding" ON breeding_events;
CREATE POLICY "update_own_breeding" ON breeding_events FOR UPDATE
  TO authenticated USING (user_has_farm_access(breeding_events.farm_id))
  WITH CHECK (user_has_farm_access(breeding_events.farm_id));

DROP POLICY IF EXISTS "delete_own_breeding" ON breeding_events;
CREATE POLICY "delete_own_breeding" ON breeding_events FOR DELETE
  TO authenticated USING (user_has_farm_access(breeding_events.farm_id));

-- Expenses
DROP POLICY IF EXISTS "select_own_expenses" ON expenses;
CREATE POLICY "select_own_expenses" ON expenses FOR SELECT
  TO authenticated USING (user_has_farm_access(expenses.farm_id));

DROP POLICY IF EXISTS "insert_own_expenses" ON expenses;
CREATE POLICY "insert_own_expenses" ON expenses FOR INSERT
  TO authenticated WITH CHECK (user_has_farm_access(expenses.farm_id));

DROP POLICY IF EXISTS "update_own_expenses" ON expenses;
CREATE POLICY "update_own_expenses" ON expenses FOR UPDATE
  TO authenticated USING (user_has_farm_access(expenses.farm_id))
  WITH CHECK (user_has_farm_access(expenses.farm_id));

DROP POLICY IF EXISTS "delete_own_expenses" ON expenses;
CREATE POLICY "delete_own_expenses" ON expenses FOR DELETE
  TO authenticated USING (user_has_farm_access(expenses.farm_id));

-- Milk sales
DROP POLICY IF EXISTS "select_own_sales" ON milk_sales;
CREATE POLICY "select_own_sales" ON milk_sales FOR SELECT
  TO authenticated USING (user_has_farm_access(milk_sales.farm_id));

DROP POLICY IF EXISTS "insert_own_sales" ON milk_sales;
CREATE POLICY "insert_own_sales" ON milk_sales FOR INSERT
  TO authenticated WITH CHECK (user_has_farm_access(milk_sales.farm_id));

DROP POLICY IF EXISTS "update_own_sales" ON milk_sales;
CREATE POLICY "update_own_sales" ON milk_sales FOR UPDATE
  TO authenticated USING (user_has_farm_access(milk_sales.farm_id))
  WITH CHECK (user_has_farm_access(milk_sales.farm_id));

DROP POLICY IF EXISTS "delete_own_sales" ON milk_sales;
CREATE POLICY "delete_own_sales" ON milk_sales FOR DELETE
  TO authenticated USING (user_has_farm_access(milk_sales.farm_id));

-- Farm tasks
DROP POLICY IF EXISTS "select_own_tasks" ON farm_tasks;
CREATE POLICY "select_own_tasks" ON farm_tasks FOR SELECT
  TO authenticated USING (user_has_farm_access(farm_tasks.farm_id));

DROP POLICY IF EXISTS "insert_own_tasks" ON farm_tasks;
CREATE POLICY "insert_own_tasks" ON farm_tasks FOR INSERT
  TO authenticated WITH CHECK (user_has_farm_access(farm_tasks.farm_id));

DROP POLICY IF EXISTS "update_own_tasks" ON farm_tasks;
CREATE POLICY "update_own_tasks" ON farm_tasks FOR UPDATE
  TO authenticated USING (user_has_farm_access(farm_tasks.farm_id))
  WITH CHECK (user_has_farm_access(farm_tasks.farm_id));

DROP POLICY IF EXISTS "delete_own_tasks" ON farm_tasks;
CREATE POLICY "delete_own_tasks" ON farm_tasks FOR DELETE
  TO authenticated USING (user_has_farm_access(farm_tasks.farm_id));

-- Audit log, tag_history, validation_overrides, farm_thresholds — update to use membership access
DROP POLICY IF EXISTS "select_own_audit" ON audit_log;
CREATE POLICY "select_own_audit" ON audit_log FOR SELECT
  TO authenticated USING (user_has_farm_access(audit_log.farm_id));

DROP POLICY IF EXISTS "insert_own_audit" ON audit_log;
CREATE POLICY "insert_own_audit" ON audit_log FOR INSERT
  TO authenticated WITH CHECK (user_has_farm_access(audit_log.farm_id));

DROP POLICY IF EXISTS "update_own_audit" ON audit_log;
CREATE POLICY "update_own_audit" ON audit_log FOR UPDATE
  TO authenticated USING (user_has_farm_access(audit_log.farm_id))
  WITH CHECK (user_has_farm_access(audit_log.farm_id));

DROP POLICY IF EXISTS "delete_own_audit" ON audit_log;
CREATE POLICY "delete_own_audit" ON audit_log FOR DELETE
  TO authenticated USING (user_has_farm_access(audit_log.farm_id));

DROP POLICY IF EXISTS "select_own_tag_history" ON tag_history;
CREATE POLICY "select_own_tag_history" ON tag_history FOR SELECT
  TO authenticated USING (user_has_farm_access(tag_history.farm_id));

DROP POLICY IF EXISTS "insert_own_tag_history" ON tag_history;
CREATE POLICY "insert_own_tag_history" ON tag_history FOR INSERT
  TO authenticated WITH CHECK (user_has_farm_access(tag_history.farm_id));

DROP POLICY IF EXISTS "update_own_tag_history" ON tag_history;
CREATE POLICY "update_own_tag_history" ON tag_history FOR UPDATE
  TO authenticated USING (user_has_farm_access(tag_history.farm_id))
  WITH CHECK (user_has_farm_access(tag_history.farm_id));

DROP POLICY IF EXISTS "delete_own_tag_history" ON tag_history;
CREATE POLICY "delete_own_tag_history" ON tag_history FOR DELETE
  TO authenticated USING (user_has_farm_access(tag_history.farm_id));

DROP POLICY IF EXISTS "select_own_overrides" ON validation_overrides;
CREATE POLICY "select_own_overrides" ON validation_overrides FOR SELECT
  TO authenticated USING (user_has_farm_access(validation_overrides.farm_id));

DROP POLICY IF EXISTS "insert_own_overrides" ON validation_overrides;
CREATE POLICY "insert_own_overrides" ON validation_overrides FOR INSERT
  TO authenticated WITH CHECK (user_has_farm_access(validation_overrides.farm_id));

DROP POLICY IF EXISTS "update_own_overrides" ON validation_overrides;
CREATE POLICY "update_own_overrides" ON validation_overrides FOR UPDATE
  TO authenticated USING (user_has_farm_access(validation_overrides.farm_id))
  WITH CHECK (user_has_farm_access(validation_overrides.farm_id));

DROP POLICY IF EXISTS "delete_own_overrides" ON validation_overrides;
CREATE POLICY "delete_own_overrides" ON validation_overrides FOR DELETE
  TO authenticated USING (user_has_farm_access(validation_overrides.farm_id));

DROP POLICY IF EXISTS "select_own_thresholds" ON farm_thresholds;
CREATE POLICY "select_own_thresholds" ON farm_thresholds FOR SELECT
  TO authenticated USING (user_has_farm_access(farm_thresholds.farm_id));

DROP POLICY IF EXISTS "insert_own_thresholds" ON farm_thresholds;
CREATE POLICY "insert_own_thresholds" ON farm_thresholds FOR INSERT
  TO authenticated WITH CHECK (user_has_farm_access(farm_thresholds.farm_id));

DROP POLICY IF EXISTS "update_own_thresholds" ON farm_thresholds;
CREATE POLICY "update_own_thresholds" ON farm_thresholds FOR UPDATE
  TO authenticated USING (user_has_farm_access(farm_thresholds.farm_id))
  WITH CHECK (user_has_farm_access(farm_thresholds.farm_id));

DROP POLICY IF EXISTS "delete_own_thresholds" ON farm_thresholds;
CREATE POLICY "delete_own_thresholds" ON farm_thresholds FOR DELETE
  TO authenticated USING (user_has_farm_access(farm_thresholds.farm_id));

-- ============ Triggers ============

-- Auto-provision FARM_OWNER when a new farm is created
CREATE OR REPLACE FUNCTION auto_provision_farm_owner()
RETURNS trigger AS $$
BEGIN
  INSERT INTO farm_memberships (farm_id, user_id, role, status)
  VALUES (NEW.id, NEW.user_id, 'FARM_OWNER', 'ACTIVE')
  ON CONFLICT (farm_id, user_id) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_auto_provision_farm_owner ON farms;
CREATE TRIGGER trg_auto_provision_farm_owner AFTER INSERT ON farms
  FOR EACH ROW EXECUTE FUNCTION auto_provision_farm_owner();

-- Prevent removal/suspension of the last FARM_OWNER
CREATE OR REPLACE FUNCTION prevent_last_owner_removal()
RETURNS trigger AS $$
DECLARE
  owner_count int;
BEGIN
  IF TG_OP = 'DELETE' THEN
    SELECT count(*) INTO owner_count
    FROM farm_memberships
    WHERE farm_id = OLD.farm_id
      AND role = 'FARM_OWNER'
      AND status = 'ACTIVE';
    IF owner_count <= 1 AND OLD.role = 'FARM_OWNER' AND OLD.status = 'ACTIVE' THEN
      RAISE EXCEPTION 'This farm must have at least one active owner.';
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF (NEW.role != 'FARM_OWNER' OR NEW.status != 'ACTIVE')
       AND (OLD.role = 'FARM_OWNER' AND OLD.status = 'ACTIVE') THEN
      SELECT count(*) INTO owner_count
      FROM farm_memberships
      WHERE farm_id = NEW.farm_id
        AND role = 'FARM_OWNER'
        AND status = 'ACTIVE';
      IF owner_count <= 1 THEN
        RAISE EXCEPTION 'This farm must have at least one active owner.';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_prevent_last_owner_removal ON farm_memberships;
CREATE TRIGGER trg_prevent_last_owner_removal BEFORE DELETE OR UPDATE ON farm_memberships
  FOR EACH ROW EXECUTE FUNCTION prevent_last_owner_removal();

-- ============ Backfill existing farms with FARM_OWNER memberships ============
INSERT INTO farm_memberships (farm_id, user_id, role, status)
SELECT f.id, f.user_id, 'FARM_OWNER', 'ACTIVE'
FROM farms f
WHERE NOT EXISTS (
  SELECT 1 FROM farm_memberships fm WHERE fm.farm_id = f.id AND fm.user_id = f.user_id
)
ON CONFLICT (farm_id, user_id) DO NOTHING;

-- ============ Indexes ============
CREATE INDEX IF NOT EXISTS idx_farm_memberships_farm_id ON farm_memberships(farm_id);
CREATE INDEX IF NOT EXISTS idx_farm_memberships_user_id ON farm_memberships(user_id);
CREATE INDEX IF NOT EXISTS idx_farm_invitations_farm_id ON farm_invitations(farm_id);
CREATE INDEX IF NOT EXISTS idx_farm_invitations_email ON farm_invitations(email);
CREATE INDEX IF NOT EXISTS idx_farm_invitations_token ON farm_invitations(token);
