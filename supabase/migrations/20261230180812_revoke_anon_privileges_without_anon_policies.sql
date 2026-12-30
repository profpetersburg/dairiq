/*
# Remove signed-out visitor privileges from tables that have no anonymous policy

1. Security
- 89 relations in the public schema granted privileges to the `anon` role (the role every
  signed-out browser request uses) while having no row level security policy that applies
  to `anon`. Row level security blocks those requests today, which is the only control
  standing between those grants and private data. Any policy later written `TO public` or
  `TO anon, authenticated` on one of them would open it to the internet with no second gate.
- This migration revokes every `anon` privilege on exactly the relations whose policies do
  not mention `anon` (or PUBLIC). Tables that intentionally serve signed-out visitors —
  the careers vacancies and applications, site settings, partners, subscription plans,
  the feature registry and order ratings — keep their grants because they have explicit
  `anon` policies.

2. Notes
- No policy, column or row is changed. Signed-in access is untouched: the `authenticated`
  role keeps all of its existing privileges.
*/

DO $$
DECLARE
  rel record;
BEGIN
  FOR rel IN
    SELECT c.oid::regclass AS ident
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
    WHERE c.relkind IN ('r', 'v', 'm')
      AND EXISTS (
        SELECT 1 FROM information_schema.role_table_grants g
        WHERE g.table_schema = 'public' AND g.table_name = c.relname AND g.grantee = 'anon'
      )
      AND NOT EXISTS (
        SELECT 1 FROM pg_policy p
        WHERE p.polrelid = c.oid
          AND (
            p.polroles = '{0}'::oid[]
            OR 'anon' IN (SELECT rolname FROM pg_roles WHERE oid = ANY (p.polroles))
          )
      )
  LOOP
    EXECUTE format('REVOKE ALL ON %s FROM anon', rel.ident);
  END LOOP;
END $$;
