-- Fix alert_preferences and alert_log RLS policies to use SECURITY DEFINER functions
-- instead of direct subqueries on farm_memberships, which can cause RLS recursion

-- Create a function to check if user is a farm admin (FARM_OWNER or FARM_ADMIN)
CREATE OR REPLACE FUNCTION public.user_is_farm_admin(check_farm_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM farm_memberships fm
    WHERE fm.farm_id = check_farm_id
    AND fm.user_id = auth.uid()
    AND fm.status = 'ACTIVE'
    AND fm.role IN ('FARM_OWNER', 'FARM_ADMIN')
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.user_is_farm_admin(uuid) TO authenticated;

-- Drop and recreate alert_preferences policies using the functions
DROP POLICY IF EXISTS "select_own_alert_prefs" ON alert_preferences;
CREATE POLICY "select_own_alert_prefs" ON alert_preferences FOR SELECT
  TO authenticated
  USING (user_has_farm_membership(alert_preferences.farm_id));

DROP POLICY IF EXISTS "insert_own_alert_prefs" ON alert_preferences;
CREATE POLICY "insert_own_alert_prefs" ON alert_preferences FOR INSERT
  TO authenticated
  WITH CHECK (user_is_farm_admin(alert_preferences.farm_id));

DROP POLICY IF EXISTS "update_own_alert_prefs" ON alert_preferences;
CREATE POLICY "update_own_alert_prefs" ON alert_preferences FOR UPDATE
  TO authenticated
  USING (user_is_farm_admin(alert_preferences.farm_id))
  WITH CHECK (user_is_farm_admin(alert_preferences.farm_id));

DROP POLICY IF EXISTS "delete_own_alert_prefs" ON alert_preferences;
CREATE POLICY "delete_own_alert_prefs" ON alert_preferences FOR DELETE
  TO authenticated
  USING (user_is_farm_admin(alert_preferences.farm_id));

-- Drop and recreate alert_log SELECT policy
DROP POLICY IF EXISTS "select_own_alert_log" ON alert_log;
CREATE POLICY "select_own_alert_log" ON alert_log FOR SELECT
  TO authenticated
  USING (user_has_farm_membership(alert_log.farm_id));
