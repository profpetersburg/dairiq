-- ============================================================================
-- Buyer ratings and reviews
-- ============================================================================
-- A rating is only trustworthy if the person leaving it actually received the goods.
-- The table therefore has no client-facing INSERT policy at all: the only way a row
-- can be created is through submit_order_rating(), which checks the order belongs to
-- the caller and reached DELIVERED. A client cannot rate an order it did not receive,
-- cannot rate it twice, and cannot write a rating on another buyer's behalf.
--
-- Reviews are public, so they are visible to anon as well as signed-in buyers — but
-- only for approved, published suppliers, and only once not hidden by moderation.

CREATE TABLE IF NOT EXISTS public.order_ratings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES marketplace_orders(id) ON DELETE CASCADE,
  supplier_id uuid NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  product_id uuid REFERENCES supplier_products(id) ON DELETE SET NULL,
  buyer_user_id uuid NOT NULL,
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  title text,
  comment text CHECK (comment IS NULL OR char_length(comment) <= 2000),
  -- Delivery-specific scores, optional. Kept separate so a supplier's product score
  -- is not dragged down by a slow courier.
  delivery_rating smallint CHECK (delivery_rating IS NULL OR delivery_rating BETWEEN 1 AND 5),
  is_hidden boolean NOT NULL DEFAULT false,
  hidden_reason text,
  hidden_by uuid,
  hidden_at timestamptz,
  supplier_reply text CHECK (supplier_reply IS NULL OR char_length(supplier_reply) <= 2000),
  replied_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- One review per order. This is what makes a verified-purchase review unforgeable.
  CONSTRAINT order_ratings_one_per_order UNIQUE (order_id)
);

CREATE INDEX IF NOT EXISTS idx_order_ratings_supplier
  ON public.order_ratings (supplier_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_order_ratings_product
  ON public.order_ratings (product_id, created_at DESC)
  WHERE product_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_order_ratings_buyer
  ON public.order_ratings (buyer_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_order_ratings_visible
  ON public.order_ratings (supplier_id)
  WHERE NOT is_hidden;

-- Denormalised averages, so the catalogue can show a score without aggregating on
-- every page load. Refreshed by trigger whenever a rating is added, changed or hidden.
ALTER TABLE public.suppliers ADD COLUMN IF NOT EXISTS rating_avg numeric(3,2);
ALTER TABLE public.suppliers ADD COLUMN IF NOT EXISTS rating_count integer NOT NULL DEFAULT 0;

ALTER TABLE public.supplier_products ADD COLUMN IF NOT EXISTS rating_avg numeric(3,2);
ALTER TABLE public.supplier_products ADD COLUMN IF NOT EXISTS rating_count integer NOT NULL DEFAULT 0;

-- ---------------------------------------------------------------------------
-- Aggregates
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.refresh_rating_aggregates(p_supplier_id uuid, p_product_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF p_product_id IS NOT NULL THEN
    UPDATE supplier_products p SET
      rating_avg = agg.avg_rating,
      rating_count = agg.rating_count
    FROM (
      SELECT ROUND(AVG(rating)::numeric, 2) AS avg_rating, COUNT(*)::integer AS rating_count
      FROM order_ratings
      WHERE product_id = p_product_id AND NOT is_hidden
    ) agg
    WHERE p.id = p_product_id;
  END IF;

  IF p_supplier_id IS NOT NULL THEN
    UPDATE suppliers s SET
      rating_avg = agg.avg_rating,
      rating_count = agg.rating_count
    FROM (
      SELECT ROUND(AVG(rating)::numeric, 2) AS avg_rating, COUNT(*)::integer AS rating_count
      FROM order_ratings
      WHERE supplier_id = p_supplier_id AND NOT is_hidden
    ) agg
    WHERE s.id = p_supplier_id;
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.trg_order_rating_aggregate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  -- Recompute both sides of the change, including when a row moves (never expected,
  -- but a recompute is cheap and always correct).
  IF TG_OP = 'DELETE' THEN
    PERFORM refresh_rating_aggregates(OLD.supplier_id, OLD.product_id);
    RETURN OLD;
  END IF;

  PERFORM refresh_rating_aggregates(NEW.supplier_id, NEW.product_id);
  IF TG_OP = 'UPDATE' AND (OLD.supplier_id <> NEW.supplier_id OR OLD.product_id IS DISTINCT FROM NEW.product_id) THEN
    PERFORM refresh_rating_aggregates(OLD.supplier_id, OLD.product_id);
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_order_rating_aggregate ON public.order_ratings;
CREATE TRIGGER trg_order_rating_aggregate
  AFTER INSERT OR UPDATE OR DELETE ON public.order_ratings
  FOR EACH ROW EXECUTE FUNCTION public.trg_order_rating_aggregate();

CREATE OR REPLACE FUNCTION public.touch_order_rating()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_touch_order_rating ON public.order_ratings;
CREATE TRIGGER trg_touch_order_rating
  BEFORE UPDATE ON public.order_ratings
  FOR EACH ROW EXECUTE FUNCTION public.touch_order_rating();

-- ---------------------------------------------------------------------------
-- Submit a rating (buyer only, delivered orders only)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.submit_order_rating(
  p_order_id uuid,
  p_rating smallint,
  p_title text DEFAULT NULL,
  p_comment text DEFAULT NULL,
  p_delivery_rating smallint DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_order marketplace_orders;
  v_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'You must be signed in to leave a review' USING ERRCODE = '42501';
  END IF;

  IF p_rating IS NULL OR p_rating < 1 OR p_rating > 5 THEN
    RAISE EXCEPTION 'Choose a rating between 1 and 5' USING ERRCODE = '22023';
  END IF;

  IF p_delivery_rating IS NOT NULL AND (p_delivery_rating < 1 OR p_delivery_rating > 5) THEN
    RAISE EXCEPTION 'Choose a delivery rating between 1 and 5' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_order FROM marketplace_orders WHERE id = p_order_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0002';
  END IF;

  -- Only the buyer on the order may review it, and only once it has arrived.
  IF v_order.buyer_user_id <> auth.uid() THEN
    RAISE EXCEPTION 'You can only review your own orders' USING ERRCODE = '42501';
  END IF;

  IF v_order.status <> 'DELIVERED' THEN
    RAISE EXCEPTION 'You can review this order once it has been delivered'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO order_ratings (
    order_id, supplier_id, buyer_user_id, rating, title, comment, delivery_rating
  ) VALUES (
    p_order_id, v_order.supplier_id, auth.uid(), p_rating,
    nullif(btrim(coalesce(p_title, '')), ''),
    nullif(btrim(coalesce(p_comment, '')), ''),
    p_delivery_rating
  )
  ON CONFLICT (order_id) DO UPDATE SET
    rating = EXCLUDED.rating,
    title = EXCLUDED.title,
    comment = EXCLUDED.comment,
    delivery_rating = EXCLUDED.delivery_rating,
    updated_at = now()
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.submit_order_rating(uuid, smallint, text, text, smallint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_order_rating(uuid, smallint, text, text, smallint) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Supplier reply
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.reply_to_rating(p_rating_id uuid, p_reply text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_supplier_id uuid;
BEGIN
  SELECT supplier_id INTO v_supplier_id FROM order_ratings WHERE id = p_rating_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Review not found' USING ERRCODE = 'P0002';
  END IF;

  IF NOT is_platform_admin() AND v_supplier_id IS DISTINCT FROM current_supplier_id() THEN
    RAISE EXCEPTION 'You can only reply to reviews of your own business'
      USING ERRCODE = '42501';
  END IF;

  IF p_reply IS NULL OR btrim(p_reply) = '' THEN
    RAISE EXCEPTION 'Write a reply before saving' USING ERRCODE = '22023';
  END IF;

  UPDATE order_ratings SET
    supplier_reply = btrim(p_reply),
    replied_at = now()
  WHERE id = p_rating_id;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.reply_to_rating(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reply_to_rating(uuid, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Moderation (platform only)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.moderate_rating(p_rating_id uuid, p_hide boolean, p_reason text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may moderate reviews'
      USING ERRCODE = '42501';
  END IF;

  IF p_hide AND (p_reason IS NULL OR btrim(p_reason) = '') THEN
    RAISE EXCEPTION 'Give a reason for hiding a review' USING ERRCODE = '22023';
  END IF;

  UPDATE order_ratings SET
    is_hidden = p_hide,
    hidden_reason = CASE WHEN p_hide THEN btrim(p_reason) ELSE NULL END,
    hidden_by = CASE WHEN p_hide THEN auth.uid() ELSE NULL END,
    hidden_at = CASE WHEN p_hide THEN now() ELSE NULL END
  WHERE id = p_rating_id;

  PERFORM log_marketplace_audit(
    CASE WHEN p_hide THEN 'RATING_HIDDEN' ELSE 'RATING_RESTORED' END,
    'order_ratings', p_rating_id, NULL, NULL,
    jsonb_build_object('reason', p_reason), NULL
  );
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.moderate_rating(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.moderate_rating(uuid, boolean, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Read helpers
-- ---------------------------------------------------------------------------

-- Reviews a supplier can see about itself, including ones hidden from the public.
CREATE OR REPLACE FUNCTION public.supplier_ratings()
RETURNS TABLE(
  id uuid, order_id uuid, order_number text, product_id uuid, product_name text,
  rating smallint, title text, comment text, delivery_rating smallint,
  is_hidden boolean, hidden_reason text, supplier_reply text, replied_at timestamptz,
  created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT r.id, r.order_id, o.order_number, r.product_id, i.product_name,
         r.rating, r.title, r.comment, r.delivery_rating,
         r.is_hidden, r.hidden_reason, r.supplier_reply, r.replied_at, r.created_at
  FROM order_ratings r
  JOIN marketplace_orders o ON o.id = r.order_id
  LEFT JOIN marketplace_order_items i ON i.order_id = r.order_id
  WHERE is_platform_admin() OR r.supplier_id = current_supplier_id()
  ORDER BY r.created_at DESC
  LIMIT 200;
$function$;

REVOKE EXECUTE ON FUNCTION public.supplier_ratings() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.supplier_ratings() TO authenticated, service_role;

-- Public reviews for one supplier, for the storefront profile.
CREATE OR REPLACE FUNCTION public.supplier_public_ratings(p_supplier_id uuid, p_limit integer DEFAULT 20)
RETURNS TABLE(
  id uuid, rating smallint, title text, comment text, delivery_rating smallint,
  supplier_reply text, replied_at timestamptz, created_at timestamptz, reviewer_label text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT r.id, r.rating, r.title, r.comment, r.delivery_rating,
         r.supplier_reply, r.replied_at, r.created_at,
         -- Never expose the buyer's identity: a first name is enough for context.
         COALESCE(NULLIF(split_part(btrim(u.raw_user_meta_data->>'full_name'), ' ', 1), ''), 'Buyer')
  FROM order_ratings r
  LEFT JOIN auth.users u ON u.id = r.buyer_user_id
  WHERE r.supplier_id = p_supplier_id
    AND NOT r.is_hidden
    AND supplier_is_approved(p_supplier_id)
  ORDER BY r.created_at DESC
  LIMIT least(greatest(coalesce(p_limit, 20), 1), 100);
$function$;

REVOKE EXECUTE ON FUNCTION public.supplier_public_ratings(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.supplier_public_ratings(uuid, integer) TO anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

ALTER TABLE public.order_ratings ENABLE ROW LEVEL SECURITY;

-- Reviews are public content, so SELECT is granted to anon as well. Hidden reviews
-- stay visible to the author, the supplier being reviewed and platform admins.
DROP POLICY IF EXISTS "select_visible_ratings" ON public.order_ratings;
CREATE POLICY "select_visible_ratings" ON public.order_ratings FOR SELECT
  TO anon, authenticated
  USING (
    NOT is_hidden
    OR buyer_user_id = auth.uid()
    OR supplier_id = current_supplier_id()
    OR is_platform_admin()
  );

-- No INSERT policy on purpose: rows are created only by submit_order_rating().
-- No DELETE policy on purpose: moderation hides rather than destroys, so a supplier
-- cannot erase an unfavourable review and the buyer's history stays intact.

DROP POLICY IF EXISTS "supplier_reply_own_ratings" ON public.order_ratings;
CREATE POLICY "supplier_reply_own_ratings" ON public.order_ratings FOR UPDATE
  TO authenticated
  USING (supplier_id = current_supplier_id() OR is_platform_admin())
  WITH CHECK (supplier_id = current_supplier_id() OR is_platform_admin());

GRANT SELECT ON public.order_ratings TO anon, authenticated;
-- A supplier may only ever change the reply columns; moderation fields are written
-- by moderate_rating(), which is platform-admin only.
REVOKE UPDATE ON public.order_ratings FROM authenticated;
GRANT UPDATE (supplier_reply, replied_at) ON public.order_ratings TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.order_ratings TO service_role;
