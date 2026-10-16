-- Drop unused view that exposes auth.users (replaced by get_platform_users_with_email() RPC)
DROP VIEW IF EXISTS platform_users_with_email;
