-- Prevent removing the last SUPER_ADMIN from platform_users
CREATE OR REPLACE FUNCTION prevent_last_super_admin_removal()
RETURNS trigger AS $$
DECLARE
  super_admin_count int;
BEGIN
  IF TG_OP = 'DELETE' THEN
    SELECT count(*) INTO super_admin_count
    FROM platform_users
    WHERE platform_role = 'SUPER_ADMIN';
    IF super_admin_count <= 1 AND OLD.platform_role = 'SUPER_ADMIN' THEN
      RAISE EXCEPTION 'Cannot remove the last super admin. Assign another super admin first.';
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.platform_role != 'SUPER_ADMIN' AND OLD.platform_role = 'SUPER_ADMIN' THEN
      SELECT count(*) INTO super_admin_count
      FROM platform_users
      WHERE platform_role = 'SUPER_ADMIN';
      IF super_admin_count <= 1 THEN
        RAISE EXCEPTION 'Cannot demote the last super admin. Assign another super admin first.';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_prevent_last_super_admin ON platform_users;
CREATE TRIGGER trg_prevent_last_super_admin BEFORE DELETE OR UPDATE ON platform_users
  FOR EACH ROW EXECUTE FUNCTION prevent_last_super_admin_removal();
