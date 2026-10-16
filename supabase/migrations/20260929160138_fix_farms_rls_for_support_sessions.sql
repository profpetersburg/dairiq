-- 1. Fix user_has_farm_access to avoid RLS recursion on farms join
-- Use org_id from support_sessions directly instead of joining farms
CREATE OR REPLACE FUNCTION user_has_farm_access(check_farm_id uuid)
RETURNS boolean AS $$
DECLARE
  farm_org_id uuid;
BEGIN
  -- Check if user has an active farm membership
  IF EXISTS (
    SELECT 1 FROM farm_memberships fm
    WHERE fm.farm_id = check_farm_id
    AND fm.user_id = auth.uid()
    AND fm.status = 'ACTIVE'
  ) THEN
    RETURN true;
  END IF;
  
  -- Check if user owns the farm (backward compat)
  IF EXISTS (
    SELECT 1 FROM farms f
    WHERE f.id = check_farm_id
    AND f.user_id = auth.uid()
  ) THEN
    RETURN true;
  END IF;
  
  -- Check if user is a platform admin with an active support session for this farm's org
  IF is_platform_admin() THEN
    -- Get the org_id from support_sessions for this user, bypassing farms RLS
    -- by matching org_id to the farm's org_id via a separate query
    SELECT f.org_id INTO farm_org_id FROM farms f WHERE f.id = check_farm_id;
    IF farm_org_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM support_sessions ss
      WHERE ss.platform_user_id = auth.uid()
      AND ss.org_id = farm_org_id
      AND ss.status = 'ACTIVE'
      AND ss.expires_at > now()
    ) THEN
      RETURN true;
    END IF;
  END IF;
  
  RETURN false;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 2. Update farms SELECT policy to also allow platform admins with active support sessions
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
    OR (
      is_platform_admin()
      AND EXISTS (
        SELECT 1 FROM support_sessions ss
        WHERE ss.platform_user_id = auth.uid()
        AND ss.org_id = farms.org_id
        AND ss.status = 'ACTIVE'
        AND ss.expires_at > now()
      )
    )
  );

-- 3. Also update farms UPDATE policy to allow support session access (read-only support 
-- would still need write access to help fix data issues)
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
    OR (
      is_platform_admin()
      AND EXISTS (
        SELECT 1 FROM support_sessions ss
        WHERE ss.platform_user_id = auth.uid()
        AND ss.org_id = farms.org_id
        AND ss.status = 'ACTIVE'
        AND ss.expires_at > now()
      )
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
    OR (
      is_platform_admin()
      AND EXISTS (
        SELECT 1 FROM support_sessions ss
        WHERE ss.platform_user_id = auth.uid()
        AND ss.org_id = farms.org_id
        AND ss.status = 'ACTIVE'
        AND ss.expires_at > now()
      )
    )
  );
