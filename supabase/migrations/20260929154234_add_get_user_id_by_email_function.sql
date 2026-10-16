-- SECURITY DEFINER function to look up a user's ID by email
-- Only callable by platform admins
CREATE OR REPLACE FUNCTION get_user_id_by_email(user_email text)
RETURNS uuid AS $$
DECLARE
  found_id uuid;
BEGIN
  IF NOT is_platform_admin() THEN
    RETURN NULL;
  END IF;
  
  SELECT id INTO found_id FROM auth.users WHERE email = user_email LIMIT 1;
  RETURN found_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Grant execute to authenticated role
GRANT EXECUTE ON FUNCTION get_user_id_by_email(text) TO authenticated;
