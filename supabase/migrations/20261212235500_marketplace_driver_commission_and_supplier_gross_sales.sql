-- Separate supplier merchandise revenue from delivery-driver earnings and
-- introduce an auditable, effective-dated driver commission configuration.

CREATE TABLE IF NOT EXISTS public.marketplace_driver_commission_configs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  commission_pct numeric(5,2) NOT NULL CHECK (
    commission_pct >= 0 AND commission_pct <= 30
    AND commission_pct * 2 = trunc(commission_pct * 2)
  ),
  currency text NOT NULL DEFAULT 'KES' CHECK (currency ~ '^[A-Z]{3}$'),
  effective_from timestamptz NOT NULL DEFAULT now(),
  effective_to timestamptz,
  created_by uuid REFERENCES auth.users(id),
  reason text NOT NULL CHECK (length(btrim(reason)) >= 5),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (effective_to IS NULL OR effective_to > effective_from)
);

CREATE INDEX IF NOT EXISTS marketplace_driver_commission_configs_active_idx
  ON public.marketplace_driver_commission_configs(currency, effective_from DESC)
  WHERE effective_to IS NULL;

ALTER TABLE public.marketplace_driver_commission_configs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Platform admins can read driver commission config"
  ON public.marketplace_driver_commission_configs;
CREATE POLICY "Platform admins can read driver commission config"
  ON public.marketplace_driver_commission_configs
  FOR SELECT TO authenticated
  USING (public.is_platform_admin());

GRANT SELECT ON public.marketplace_driver_commission_configs TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.marketplace_driver_commission_configs FROM anon, authenticated;

ALTER TABLE public.delivery_assignments
  ADD COLUMN IF NOT EXISTS driver_commission_pct numeric(5,2) NOT NULL DEFAULT 0
    CHECK (driver_commission_pct >= 0 AND driver_commission_pct <= 30),
  ADD COLUMN IF NOT EXISTS driver_commission_amount numeric(12,2) NOT NULL DEFAULT 0
    CHECK (driver_commission_amount >= 0);

CREATE OR REPLACE FUNCTION public.set_marketplace_driver_commission(
  p_commission_pct numeric,
  p_reason text,
  p_currency text DEFAULT 'KES',
  p_effective_from timestamptz DEFAULT now()
) RETURNS public.marketplace_driver_commission_configs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_previous public.marketplace_driver_commission_configs%ROWTYPE;
  v_new public.marketplace_driver_commission_configs%ROWTYPE;
  v_start timestamptz := COALESCE(p_effective_from, now());
  v_currency text := upper(COALESCE(NULLIF(btrim(p_currency), ''), 'KES'));
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may change driver commission settings'
      USING ERRCODE = '42501';
  END IF;
  IF p_commission_pct IS NULL OR p_commission_pct < 0 OR p_commission_pct > 30
     OR p_commission_pct * 2 <> trunc(p_commission_pct * 2) THEN
    RAISE EXCEPTION 'Driver commission must be between 0 and 30 percent in 0.5 percent increments'
      USING ERRCODE = '22023';
  END IF;
  IF p_reason IS NULL OR length(btrim(p_reason)) < 5 THEN
    RAISE EXCEPTION 'A reason of at least five characters is required'
      USING ERRCODE = '22023';
  END IF;
  IF v_currency !~ '^[A-Z]{3}$' THEN
    RAISE EXCEPTION 'A valid three-letter currency is required'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_previous
  FROM public.marketplace_driver_commission_configs
  WHERE currency = v_currency AND effective_to IS NULL
  ORDER BY effective_from DESC
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    IF v_start <= v_previous.effective_from THEN
      RAISE EXCEPTION 'The new effective date must be later than the current configuration'
        USING ERRCODE = '22023';
    END IF;
    UPDATE public.marketplace_driver_commission_configs
    SET effective_to = v_start
    WHERE id = v_previous.id;
  END IF;

  INSERT INTO public.marketplace_driver_commission_configs
    (commission_pct, currency, effective_from, created_by, reason)
  VALUES
    (p_commission_pct, v_currency, v_start, auth.uid(), btrim(p_reason))
  RETURNING * INTO v_new;

  PERFORM public.log_marketplace_audit(
    'DRIVER_COMMISSION_CONFIG_CHANGED',
    'marketplace_driver_commission_config',
    v_new.id,
    NULL,
    CASE WHEN v_previous.id IS NULL THEN NULL ELSE to_jsonb(v_previous) END,
    to_jsonb(v_new),
    p_reason
  );
  RETURN v_new;
END;
$$;

REVOKE ALL ON FUNCTION public.set_marketplace_driver_commission(numeric,text,text,timestamptz)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_marketplace_driver_commission(numeric,text,text,timestamptz)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.snapshot_driver_commission()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_currency text;
  v_rate numeric := 0;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT COALESCE(o.currency, 'KES') INTO v_currency
    FROM public.marketplace_orders o
    WHERE o.id = NEW.order_id;

    SELECT c.commission_pct INTO v_rate
    FROM public.marketplace_driver_commission_configs c
    WHERE c.currency = COALESCE(v_currency, 'KES')
      AND c.effective_from <= now()
      AND (c.effective_to IS NULL OR c.effective_to > now())
    ORDER BY c.effective_from DESC
    LIMIT 1;

    NEW.driver_commission_pct := COALESCE(v_rate, 0);
    NEW.driver_commission_amount := 0;
    NEW.pricing_snapshot := COALESCE(NEW.pricing_snapshot, '{}'::jsonb)
      || jsonb_build_object('driver_commission_pct', NEW.driver_commission_pct);
  END IF;

  IF NEW.status = 'COMPLETED' THEN
    NEW.driver_commission_amount := ROUND(
      GREATEST(COALESCE(NEW.fee_to_driver, 0), 0)
      * GREATEST(COALESCE(NEW.driver_commission_pct, 0), 0) / 100,
      2
    );
  ELSE
    NEW.driver_commission_amount := 0;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_snapshot_driver_commission ON public.delivery_assignments;
CREATE TRIGGER trg_snapshot_driver_commission
  BEFORE INSERT OR UPDATE OF status, fee_to_driver
  ON public.delivery_assignments
  FOR EACH ROW
  EXECUTE FUNCTION public.snapshot_driver_commission();

CREATE OR REPLACE FUNCTION public.supplier_dashboard_stats()
RETURNS TABLE(
  gross_sales numeric,
  commission_paid numeric,
  net_payable numeric,
  total_orders integer,
  pending_orders integer,
  completed_orders integer,
  currency text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    COALESCE(SUM(o.subtotal) FILTER (
      WHERE o.status NOT IN ('CANCELLED', 'PENDING_PAYMENT')
    ), 0) AS gross_sales,
    COALESCE(SUM(o.commission_amount) FILTER (
      WHERE o.status NOT IN ('CANCELLED', 'PENDING_PAYMENT')
    ), 0) AS commission_paid,
    COALESCE(SUM(o.supplier_payable) FILTER (
      WHERE o.status NOT IN ('CANCELLED', 'PENDING_PAYMENT')
    ), 0) AS net_payable,
    COUNT(*)::integer AS total_orders,
    COUNT(*) FILTER (WHERE o.status IN (
      'PENDING_PAYMENT','PAID','ACCEPTED','PREPARING','DISPATCHED','OUT_FOR_DELIVERY'
    ))::integer AS pending_orders,
    COUNT(*) FILTER (WHERE o.status = 'DELIVERED')::integer AS completed_orders,
    COALESCE((
      SELECT o2.currency FROM public.marketplace_orders o2
      WHERE o2.supplier_id = public.current_supplier_id()
      LIMIT 1
    ), 'KES') AS currency
  FROM public.marketplace_orders o
  WHERE o.supplier_id = public.current_supplier_id();
$$;

DROP FUNCTION IF EXISTS public.driver_earnings_summary();
CREATE FUNCTION public.driver_earnings_summary()
RETURNS TABLE(
  gross_earnings numeric,
  commission_total numeric,
  total_earnings numeric,
  completed_count integer,
  avg_rating numeric,
  rating_count integer,
  currency text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    COALESCE(SUM(a.fee_to_driver), 0) AS gross_earnings,
    COALESCE(SUM(a.driver_commission_amount), 0) AS commission_total,
    COALESCE(SUM(GREATEST(a.fee_to_driver - a.driver_commission_amount, 0)), 0) AS total_earnings,
    COUNT(*) FILTER (WHERE a.status = 'COMPLETED')::integer AS completed_count,
    d.rating_avg,
    d.rating_count,
    COALESCE((
      SELECT o.currency
      FROM public.delivery_assignments a2
      JOIN public.marketplace_orders o ON o.id = a2.order_id
      WHERE a2.driver_id = d.id AND a2.status = 'COMPLETED'
      ORDER BY a2.completed_at DESC
      LIMIT 1
    ), 'KES') AS currency
  FROM public.delivery_drivers d
  LEFT JOIN public.delivery_assignments a
    ON a.driver_id = d.id AND a.status = 'COMPLETED'
  WHERE d.id = public.current_driver_id()
  GROUP BY d.id, d.rating_avg, d.rating_count;
$$;

REVOKE ALL ON FUNCTION public.driver_earnings_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.driver_earnings_summary() TO authenticated;

DROP FUNCTION IF EXISTS public.driver_delivery_history(integer);
CREATE FUNCTION public.driver_delivery_history(p_limit integer DEFAULT 50)
RETURNS TABLE(
  assignment_id uuid,
  order_id uuid,
  order_number text,
  supplier_name text,
  assignment_status text,
  fee_to_driver numeric,
  driver_commission_pct numeric,
  driver_commission_amount numeric,
  net_earnings numeric,
  currency text,
  delivery_address text,
  has_proof boolean,
  completed_at timestamptz,
  created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    a.id,
    o.id,
    o.order_number,
    COALESCE(s.trading_name, s.legal_name),
    a.status,
    a.fee_to_driver,
    a.driver_commission_pct,
    a.driver_commission_amount,
    GREATEST(COALESCE(a.fee_to_driver, 0) - COALESCE(a.driver_commission_amount, 0), 0),
    o.currency,
    o.delivery_address,
    EXISTS (SELECT 1 FROM public.delivery_proof p WHERE p.assignment_id = a.id),
    a.completed_at,
    a.created_at
  FROM public.delivery_assignments a
  JOIN public.marketplace_orders o ON o.id = a.order_id
  JOIN public.suppliers s ON s.id = a.supplier_id
  WHERE a.driver_id = public.current_driver_id()
    AND a.status IN ('COMPLETED', 'FAILED', 'CANCELLED', 'DECLINED')
  ORDER BY a.created_at DESC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100);
$$;

REVOKE ALL ON FUNCTION public.driver_delivery_history(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.driver_delivery_history(integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.request_driver_payout(
  p_amount numeric,
  p_method text,
  p_mobile_provider text DEFAULT NULL,
  p_mobile_number text DEFAULT NULL,
  p_bank_name text DEFAULT NULL,
  p_bank_branch text DEFAULT NULL,
  p_account_number text DEFAULT NULL,
  p_account_holder_name text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_driver_id uuid := public.current_driver_id();
  v_total_earnings numeric := 0;
  v_pending numeric := 0;
  v_available numeric := 0;
  v_currency text := 'KES';
  v_request_id uuid;
BEGIN
  IF v_driver_id IS NULL THEN
    RAISE EXCEPTION 'You must be a registered driver to request a payout.' USING ERRCODE = '42501';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Payout amount must be greater than zero.' USING ERRCODE = '22023';
  END IF;
  IF p_method NOT IN ('MOBILE_MONEY', 'BANK') THEN
    RAISE EXCEPTION 'Invalid payout method.' USING ERRCODE = '22023';
  END IF;
  IF p_method = 'MOBILE_MONEY' AND (p_mobile_number IS NULL OR p_mobile_provider IS NULL) THEN
    RAISE EXCEPTION 'Mobile money number and provider are required.' USING ERRCODE = '22023';
  END IF;
  IF p_method = 'BANK' AND (p_bank_name IS NULL OR p_account_number IS NULL) THEN
    RAISE EXCEPTION 'Bank name and account number are required.' USING ERRCODE = '22023';
  END IF;
  IF p_account_holder_name IS NULL OR length(trim(p_account_holder_name)) < 2 THEN
    RAISE EXCEPTION 'Account holder name is required.' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(SUM(GREATEST(
    COALESCE(a.fee_to_driver, 0) - COALESCE(a.driver_commission_amount, 0), 0
  )), 0)
  INTO v_total_earnings
  FROM public.delivery_assignments a
  WHERE a.driver_id = v_driver_id
    AND a.status = 'COMPLETED';

  SELECT o.currency INTO v_currency
  FROM public.delivery_assignments a
  JOIN public.marketplace_orders o ON o.id = a.order_id
  WHERE a.driver_id = v_driver_id AND a.status = 'COMPLETED'
  ORDER BY a.completed_at ASC
  LIMIT 1;
  v_currency := COALESCE(v_currency, 'KES');

  SELECT COALESCE(SUM(r.amount), 0)
  INTO v_pending
  FROM public.driver_payout_requests r
  WHERE r.driver_id = v_driver_id
    AND r.status IN ('PENDING', 'APPROVED', 'PAID');

  v_available := v_total_earnings - v_pending;
  IF v_available <= 0 THEN
    RAISE EXCEPTION 'You have no available balance to withdraw.' USING ERRCODE = '22023';
  END IF;
  IF p_amount > v_available THEN
    RAISE EXCEPTION 'Requested amount % exceeds your available balance of %.', p_amount, v_available
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.driver_payout_requests (
    driver_id, amount, currency, method, mobile_provider, mobile_number,
    bank_name, bank_branch, account_number, account_holder_name, status
  ) VALUES (
    v_driver_id, p_amount, v_currency, p_method, p_mobile_provider, p_mobile_number,
    p_bank_name, p_bank_branch, p_account_number, trim(p_account_holder_name), 'PENDING'
  ) RETURNING id INTO v_request_id;

  RETURN v_request_id;
END;
$$;

REVOKE ALL ON FUNCTION public.request_driver_payout(numeric,text,text,text,text,text,text,text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_driver_payout(numeric,text,text,text,text,text,text,text)
  TO authenticated;
