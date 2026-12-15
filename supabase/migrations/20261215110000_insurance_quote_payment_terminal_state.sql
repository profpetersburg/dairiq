-- Make insurance quote/payment lifecycle terminal after payment or expiry.
-- A paid quote must never be reopened by a later poll/sync upsert.

ALTER TABLE public.insurance_quotes
  DROP CONSTRAINT IF EXISTS insurance_quotes_status_check;

ALTER TABLE public.insurance_quotes
  ADD CONSTRAINT insurance_quotes_status_check
  CHECK (status = ANY (ARRAY[
    'PENDING'::text,
    'AVAILABLE'::text,
    'ACCEPTED'::text,
    'PAID'::text,
    'REJECTED'::text,
    'EXPIRED'::text
  ]));

CREATE OR REPLACE FUNCTION public.prevent_insurance_quote_reopening()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_application record;
BEGIN
  SELECT status, payment_confirmed_at, payment_initiated_at
    INTO v_application
    FROM public.insurance_applications
   WHERE id = NEW.application_id;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  -- A confirmed payment (or any later policy state) makes this quote paid,
  -- including stale quote rows inserted by an out-of-order status sync.
  IF v_application.payment_confirmed_at IS NOT NULL
     OR v_application.status IN (
       'PAYMENT_CONFIRMED',
       'SETTLEMENT_PENDING',
       'POLICY_ISSUANCE_PENDING',
       'POLICY_ISSUED',
       'ACTIVE'
     ) THEN
    NEW.status := 'PAID';
    NEW.accepted_total := COALESCE(NEW.accepted_total, NEW.total_payable);
    NEW.fee_accepted := true;
    NEW.partner_fee_accepted := true;
    NEW.terms_accepted := true;
    NEW.accepted_quote_ref := COALESCE(NEW.accepted_quote_ref, NEW.modela_quote_ref, NEW.quote_reference);
    NEW.accepted_at := COALESCE(NEW.accepted_at, v_application.payment_confirmed_at, now());
    RETURN NEW;
  END IF;

  -- Once a payment attempt has started, a stale quote sync may not make the
  -- quote payable again while Modela's payment result is being reconciled.
  IF v_application.payment_initiated_at IS NOT NULL
     OR v_application.status = 'PAYMENT_INITIATED' THEN
    IF TG_OP = 'INSERT' OR NEW.status = 'AVAILABLE' THEN
      NEW.status := 'ACCEPTED';
    END IF;
    NEW.accepted_total := COALESCE(NEW.accepted_total, NEW.total_payable);
    NEW.fee_accepted := true;
    NEW.partner_fee_accepted := true;
    NEW.terms_accepted := true;
    NEW.accepted_quote_ref := COALESCE(NEW.accepted_quote_ref, NEW.modela_quote_ref, NEW.quote_reference);
    NEW.accepted_at := COALESCE(NEW.accepted_at, now());
    RETURN NEW;
  END IF;

  IF v_application.status = 'EXPIRED' THEN
    NEW.status := 'EXPIRED';
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'PAID' THEN
      NEW.status := 'PAID';
    ELSIF OLD.status IN ('ACCEPTED', 'EXPIRED', 'REJECTED')
          AND NEW.status = 'AVAILABLE' THEN
      NEW.status := OLD.status;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_insurance_quote_reopening()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prevent_insurance_quote_reopening()
  TO service_role;

DROP TRIGGER IF EXISTS trg_prevent_insurance_quote_reopening
  ON public.insurance_quotes;

CREATE TRIGGER trg_prevent_insurance_quote_reopening
BEFORE INSERT OR UPDATE OF status ON public.insurance_quotes
FOR EACH ROW
EXECUTE FUNCTION public.prevent_insurance_quote_reopening();

CREATE OR REPLACE FUNCTION public.sync_insurance_quote_payment_state()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_quote_id uuid;
BEGIN
  IF NEW.payment_confirmed_at IS NOT NULL
     OR NEW.status IN (
       'PAYMENT_CONFIRMED',
       'SETTLEMENT_PENDING',
       'POLICY_ISSUANCE_PENDING',
       'POLICY_ISSUED',
       'ACTIVE'
     ) THEN
    SELECT id
      INTO v_quote_id
      FROM public.insurance_quotes
     WHERE application_id = NEW.id
       AND status IN ('PENDING', 'AVAILABLE', 'ACCEPTED', 'PAID')
     ORDER BY
       (accepted_quote_ref IS NOT NULL) DESC,
       accepted_at DESC NULLS LAST,
       created_at DESC
     LIMIT 1;

    IF v_quote_id IS NOT NULL THEN
      UPDATE public.insurance_quotes
         SET status = 'EXPIRED'
       WHERE application_id = NEW.id
         AND id <> v_quote_id
         AND status IN ('PENDING', 'AVAILABLE', 'ACCEPTED');

      UPDATE public.insurance_quotes
         SET status = 'PAID',
             accepted_total = COALESCE(accepted_total, total_payable),
             fee_accepted = true,
             partner_fee_accepted = true,
             terms_accepted = true,
             accepted_quote_ref = COALESCE(accepted_quote_ref, modela_quote_ref, quote_reference),
             accepted_at = COALESCE(accepted_at, NEW.payment_confirmed_at, now())
       WHERE id = v_quote_id
         AND status IN ('PENDING', 'AVAILABLE', 'ACCEPTED');
    END IF;
  ELSIF NEW.status = 'EXPIRED'
        AND NEW.payment_confirmed_at IS NULL
        AND NEW.payment_initiated_at IS NULL THEN
    UPDATE public.insurance_quotes
       SET status = 'EXPIRED'
     WHERE application_id = NEW.id
       AND status = 'AVAILABLE';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_insurance_quote_payment_state()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_insurance_quote_payment_state()
  TO service_role;

DROP TRIGGER IF EXISTS trg_sync_insurance_quote_payment_state
  ON public.insurance_applications;

CREATE TRIGGER trg_sync_insurance_quote_payment_state
AFTER UPDATE OF status, payment_confirmed_at, payment_initiated_at
ON public.insurance_applications
FOR EACH ROW
WHEN (
  NEW.status IS DISTINCT FROM OLD.status
  OR NEW.payment_confirmed_at IS DISTINCT FROM OLD.payment_confirmed_at
  OR NEW.payment_initiated_at IS DISTINCT FROM OLD.payment_initiated_at
)
EXECUTE FUNCTION public.sync_insurance_quote_payment_state();

-- Repair existing records without changing application or policy lifecycle data.
WITH latest_paid_quote AS (
  SELECT DISTINCT ON (q.application_id)
         q.id, q.application_id
    FROM public.insurance_quotes q
    JOIN public.insurance_applications a ON a.id = q.application_id
   WHERE (
     a.payment_confirmed_at IS NOT NULL
     OR a.status IN (
       'PAYMENT_CONFIRMED',
       'SETTLEMENT_PENDING',
       'POLICY_ISSUANCE_PENDING',
       'POLICY_ISSUED',
       'ACTIVE'
     )
   )
     AND q.status IN ('PENDING', 'AVAILABLE', 'ACCEPTED', 'PAID')
   ORDER BY q.application_id,
            (q.accepted_quote_ref IS NOT NULL) DESC,
            q.accepted_at DESC NULLS LAST,
            q.created_at DESC
)
UPDATE public.insurance_quotes q
   SET status = 'PAID',
       accepted_total = COALESCE(q.accepted_total, q.total_payable),
       fee_accepted = true,
       partner_fee_accepted = true,
       terms_accepted = true,
       accepted_quote_ref = COALESCE(q.accepted_quote_ref, q.modela_quote_ref, q.quote_reference),
       accepted_at = COALESCE(q.accepted_at, a.payment_confirmed_at, now())
  FROM latest_paid_quote lp
  JOIN public.insurance_applications a ON a.id = lp.application_id
 WHERE q.id = lp.id;

WITH latest_paid_quote AS (
  SELECT DISTINCT ON (q.application_id)
         q.id, q.application_id
    FROM public.insurance_quotes q
    JOIN public.insurance_applications a ON a.id = q.application_id
   WHERE (
     a.payment_confirmed_at IS NOT NULL
     OR a.status IN (
       'PAYMENT_CONFIRMED',
       'SETTLEMENT_PENDING',
       'POLICY_ISSUANCE_PENDING',
       'POLICY_ISSUED',
       'ACTIVE'
     )
   )
     AND q.status IN ('PENDING', 'AVAILABLE', 'ACCEPTED', 'PAID')
   ORDER BY q.application_id,
            (q.accepted_quote_ref IS NOT NULL) DESC,
            q.accepted_at DESC NULLS LAST,
            q.created_at DESC
)
UPDATE public.insurance_quotes q
   SET status = 'EXPIRED'
  FROM public.insurance_applications a
 WHERE a.id = q.application_id
   AND (
     a.payment_confirmed_at IS NOT NULL
     OR a.status IN (
       'PAYMENT_CONFIRMED',
       'SETTLEMENT_PENDING',
       'POLICY_ISSUANCE_PENDING',
       'POLICY_ISSUED',
       'ACTIVE'
     )
   )
   AND q.status IN ('PENDING', 'AVAILABLE', 'ACCEPTED')
   AND NOT EXISTS (SELECT 1 FROM latest_paid_quote lp WHERE lp.id = q.id);

UPDATE public.insurance_quotes q
   SET status = 'EXPIRED'
  FROM public.insurance_applications a
 WHERE a.id = q.application_id
   AND a.status = 'EXPIRED'
   AND a.payment_confirmed_at IS NULL
   AND a.payment_initiated_at IS NULL
   AND q.status = 'AVAILABLE';
