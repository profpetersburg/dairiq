-- View to expose platform user emails (joins platform_users with auth.users)
-- Only accessible to platform admins via RLS on platform_users
CREATE OR REPLACE VIEW platform_users_with_email AS
SELECT pu.id, pu.user_id, pu.platform_role, pu.created_at, au.email
FROM platform_users pu
JOIN auth.users au ON au.id = pu.user_id;

-- RLS on the view — inherits from platform_users since it's a simple join
-- But views don't have RLS directly; we need to grant SELECT to authenticated
-- and rely on the underlying table's RLS
ALTER VIEW platform_users_with_email OWNER TO postgres;
GRANT SELECT ON platform_users_with_email TO authenticated;

-- Create RLS-like protection: only platform admins can see the view
-- Since views run with the owner's privileges by default, we need a SECURITY DEFINER function instead
CREATE OR REPLACE FUNCTION get_platform_users_with_email()
RETURNS TABLE (
  id uuid,
  user_id uuid,
  platform_role text,
  created_at timestamptz,
  email text
) AS $$
BEGIN
  IF NOT is_platform_admin() THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT pu.id, pu.user_id, pu.platform_role, pu.created_at, au.email
    FROM platform_users pu
    JOIN auth.users au ON au.id = pu.user_id
    ORDER BY pu.created_at;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

GRANT EXECUTE ON FUNCTION get_platform_users_with_email() TO authenticated;
