CREATE OR REPLACE FUNCTION public.ensure_vet_individual_billing_account()
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_account_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.veterinarian_profiles vp
    WHERE vp.user_id = v_user_id
      AND vp.verification_status = 'APPROVED'
  ) THEN
    RAISE EXCEPTION 'An approved veterinarian profile is required'
      USING ERRCODE = '42501';
  END IF;

  SELECT a.id
    INTO v_account_id
  FROM public.vet_billing_accounts a
  WHERE a.account_type = 'INDIVIDUAL'
    AND a.owner_user_id = v_user_id;

  IF v_account_id IS NULL THEN
    INSERT INTO public.vet_billing_accounts (account_type, owner_user_id, status)
    VALUES ('INDIVIDUAL', v_user_id, 'ACTIVE')
    ON CONFLICT (owner_user_id) WHERE account_type = 'INDIVIDUAL'
    DO NOTHING
    RETURNING id INTO v_account_id;

    IF v_account_id IS NULL THEN
      SELECT a.id
        INTO v_account_id
      FROM public.vet_billing_accounts a
      WHERE a.account_type = 'INDIVIDUAL'
        AND a.owner_user_id = v_user_id;
    END IF;
  END IF;

  IF v_account_id IS NULL THEN
    RAISE EXCEPTION 'Unable to initialise veterinarian billing account'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN v_account_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.ensure_vet_individual_billing_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ensure_vet_individual_billing_account() TO authenticated;

NOTIFY pgrst, 'reload schema';
