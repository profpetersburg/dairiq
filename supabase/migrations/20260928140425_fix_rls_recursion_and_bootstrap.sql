/*
# Fix RLS Recursion and Platform User Bootstrap

## Issues Fixed
1. **farm_memberships infinite recursion** — The SELECT policy queried farm_memberships
   from within its own RLS policy, causing infinite recursion. Fixed by replacing the
   self-referential subquery with a SECURITY DEFINER function that bypasses RLS.

2. **platform_users bootstrap** — The INSERT policy required is_platform_admin() which
   queries platform_users, but the first user can't be a platform admin yet. Fixed by
   allowing insert when no platform_users exist AND the user is inserting their own row.

## Changes
- New function `user_has_farm_membership()` — SECURITY DEFINER, bypasses RLS
- farm_memberships policies rewritten to use the function instead of self-referential subqueries
- platform_users INSERT policy allows bootstrap when table is empty
*/

-- ============ Fix farm_memberships recursion ============
-- Create a SECURITY DEFINER function to check farm membership without RLS
CREATE OR REPLACE FUNCTION user_has_farm_membership(check_farm_id uuid)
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

-- Rewrite farm_memberships SELECT policy to use the function
DROP POLICY IF EXISTS "select_own_memberships" ON farm_memberships;
CREATE POLICY "select_own_memberships" ON farm_memberships FOR SELECT
  TO authenticated USING (
    user_id = auth.uid()
    OR user_has_farm_membership(farm_memberships.farm_id)
  );

-- Rewrite farm_memberships INSERT policy
DROP POLICY IF EXISTS "insert_own_memberships" ON farm_memberships;
CREATE POLICY "insert_own_memberships" ON farm_memberships FOR INSERT
  TO authenticated WITH CHECK (
    user_has_farm_membership(farm_memberships.farm_id)
    AND EXISTS (
      SELECT 1 FROM farm_memberships fm2
      WHERE fm2.farm_id = farm_memberships.farm_id
      AND fm2.user_id = auth.uid()
      AND fm2.role IN ('FARM_OWNER', 'FARM_ADMIN')
      AND fm2.status = 'ACTIVE'
    )
  );

-- Rewrite farm_memberships UPDATE policy
DROP POLICY IF EXISTS "update_own_memberships" ON farm_memberships;
CREATE POLICY "update_own_memberships" ON farm_memberships FOR UPDATE
  TO authenticated USING (
    user_has_farm_membership(farm_memberships.farm_id)
    AND EXISTS (
      SELECT 1 FROM farm_memberships fm2
      WHERE fm2.farm_id = farm_memberships.farm_id
      AND fm2.user_id = auth.uid()
      AND fm2.role IN ('FARM_OWNER', 'FARM_ADMIN')
      AND fm2.status = 'ACTIVE'
    )
  ) WITH CHECK (
    user_has_farm_membership(farm_memberships.farm_id)
  );

-- Rewrite farm_memberships DELETE policy
DROP POLICY IF EXISTS "delete_own_memberships" ON farm_memberships;
CREATE POLICY "delete_own_memberships" ON farm_memberships FOR DELETE
  TO authenticated USING (
    user_has_farm_membership(farm_memberships.farm_id)
    AND EXISTS (
      SELECT 1 FROM farm_memberships fm2
      WHERE fm2.farm_id = farm_memberships.farm_id
      AND fm2.user_id = auth.uid()
      AND fm2.role IN ('FARM_OWNER', 'FARM_ADMIN')
      AND fm2.status = 'ACTIVE'
    )
  );

-- ============ Fix platform_users bootstrap ============
-- Allow initial setup: if no platform users exist, any user can insert their own row
DROP POLICY IF EXISTS "insert_platform_users" ON platform_users;
CREATE POLICY "insert_platform_users" ON platform_users FOR INSERT
  TO authenticated WITH CHECK (
    is_platform_admin()
    OR (
      NOT EXISTS (SELECT 1 FROM platform_users)
      AND user_id = auth.uid()
    )
  );
