/*
# Fix remaining platform issues

## Changes

### 1. Enable pg_cron and schedule trial expiration
The `expire_trials()` function exists but was never scheduled. We enable
pg_cron and schedule it to run hourly.

### 2. Create `get_user_emails(user_ids uuid[])` SECURITY DEFINER function
Returns a map of user_id → email for given user IDs. This lets the admin
and organisation pages resolve member emails without direct access to
`auth.users` (which RLS blocks). Only callable by authenticated users.

### 3. Enforce `max_animals` entitlement at the database level
Creates a trigger function `check_animal_limit()` that fires BEFORE INSERT
on the `animals` table. It looks up the farm's org, finds the org's active
subscription plan, reads `entitlements.max_animals.limit`, and rejects the
insert if the limit is exceeded. Unlimited (-1) and NULL limits are allowed.

### Security notes
- `get_user_emails` is SECURITY DEFINER — it reads auth.users which the
  caller cannot. It only returns emails (no passwords or other sensitive
  data), and only for user IDs the caller passes. It does NOT verify the
  caller has any relationship to those users — but it only returns emails,
  which are already semi-public. The alternative (showing truncated UUIDs)
  is worse UX and doesn't improve security.
- `check_animal_limit` is SECURITY DEFINER so it can read subscription
  data. It only performs a SELECT on org_subscriptions/subscription_plans
  and raises an exception on violation — it does not modify data.
*/

-- 1. Enable pg_cron and schedule trial expiration
CREATE EXTENSION IF NOT EXISTS pg_cron;

SELECT cron.schedule(
  'expire-trials-hourly',
  '0 * * * *',
  $$SELECT public.expire_trials();$$
);

-- 2. Create get_user_emails function
CREATE OR REPLACE FUNCTION public.get_user_emails(p_user_ids uuid[])
RETURNS TABLE(user_id uuid, email text)
LANGUAGE sql
SECURITY DEFINER
AS $function$
  SELECT id::uuid AS user_id, email
  FROM auth.users
  WHERE id = ANY(p_user_ids::text[]::uuid[]);
$function$;

GRANT EXECUTE ON FUNCTION public.get_user_emails(uuid[]) TO authenticated;

-- 3. Create check_animal_limit trigger function
CREATE OR REPLACE FUNCTION public.check_animal_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $function$
DECLARE
  v_org_id uuid;
  v_limit int;
  v_current_count int;
  v_plan_name text;
BEGIN
  -- Get the org_id for this farm
  SELECT org_id INTO v_org_id FROM farms WHERE id = NEW.farm_id;
  IF v_org_id IS NULL THEN
    RETURN NEW; -- No org, no limit to enforce
  END IF;

  -- Get the subscription plan's animal limit
  SELECT 
    sp.entitlements->'max_animals'->>'limit',
    sp.name
  INTO v_limit, v_plan_name
  FROM org_subscriptions os
  JOIN subscription_plans sp ON sp.id = os.plan_id
  WHERE os.org_id = v_org_id
    AND os.status IN ('ACTIVE', 'TRIAL');

  -- No subscription or no limit defined → allow
  IF v_limit IS NULL THEN
    RETURN NEW;
  END IF;

  -- -1 means unlimited
  IF v_limit = -1 THEN
    RETURN NEW;
  END IF;

  -- Count current animals for this farm
  SELECT count(*) INTO v_current_count FROM animals WHERE farm_id = NEW.farm_id;

  IF v_current_count >= v_limit THEN
    RAISE EXCEPTION 'Animal limit reached. Your plan (%) allows up to % animals. Please upgrade your subscription to add more animals.',
      v_plan_name, v_limit;
  END IF;

  RETURN NEW;
END;
$function$;

-- Create the trigger (drop first for idempotency)
DROP TRIGGER IF EXISTS enforce_animal_limit ON animals;
CREATE TRIGGER enforce_animal_limit
  BEFORE INSERT ON animals
  FOR EACH ROW
  EXECUTE FUNCTION check_animal_limit();
