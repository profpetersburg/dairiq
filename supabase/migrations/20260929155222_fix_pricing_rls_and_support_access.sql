-- Allow anon role to read subscription_plans (for public landing page pricing)
DROP POLICY IF EXISTS "select_plans" ON subscription_plans;
CREATE POLICY "select_plans" ON subscription_plans FOR SELECT
  TO anon, authenticated USING (true);

-- Grant SELECT to anon
GRANT SELECT ON subscription_plans TO anon;

-- Update user_has_farm_access to also check for active support sessions
-- This allows platform admins with an active support session to access farm data
CREATE OR REPLACE FUNCTION user_has_farm_access(check_farm_id uuid)
RETURNS boolean AS $$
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
  
  -- Check if user is a platform admin with an active support session for this farm's org
  IF is_platform_admin() AND EXISTS (
    SELECT 1 FROM support_sessions ss
    JOIN farms f ON f.id = check_farm_id
    WHERE ss.platform_user_id = auth.uid()
    AND ss.org_id = f.org_id
    AND ss.status = 'ACTIVE'
    AND ss.expires_at > now()
  ) THEN
    RETURN true;
  END IF;
  
  RETURN false;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
