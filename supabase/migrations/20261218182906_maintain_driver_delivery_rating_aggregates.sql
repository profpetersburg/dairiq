-- Delivery ratings belong to the driver who completed the order, not the supplier.
-- Preserve the existing supplier/product rating trigger. Driver totals are
-- derived only from visible delivery_rating values, never product stars.
CREATE SCHEMA IF NOT EXISTS marketplace_rating_private;
REVOKE ALL ON SCHEMA marketplace_rating_private FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION marketplace_rating_private.refresh_driver_rating(p_driver_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_average numeric;
  v_count integer;
BEGIN
  -- Serialize concurrent recomputes for the same driver before reading ratings.
  PERFORM 1 FROM public.delivery_drivers WHERE id = p_driver_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN RETURN; END IF;

  SELECT round(avg(r.delivery_rating), 2), count(*)::integer INTO v_average, v_count
  FROM (
    SELECT DISTINCT a.order_id
    FROM public.delivery_assignments a
    WHERE a.driver_id = p_driver_id AND a.status = 'COMPLETED'
  ) orders
  JOIN public.order_ratings r ON r.order_id = orders.order_id
  JOIN LATERAL (
    -- At most one rating per order. If historical data has multiple completed
    -- assignments, attribute it to the most recently completed assignment.
    SELECT a.driver_id
    FROM public.delivery_assignments a
    WHERE a.order_id = orders.order_id AND a.status = 'COMPLETED'
    ORDER BY a.completed_at DESC NULLS LAST, a.created_at DESC, a.id DESC
    LIMIT 1
  ) delivered ON delivered.driver_id = p_driver_id
  WHERE NOT r.is_hidden AND r.delivery_rating IS NOT NULL;

  UPDATE public.delivery_drivers
  SET rating_avg = v_average, rating_count = v_count
  WHERE id = p_driver_id
    AND (rating_avg IS DISTINCT FROM v_average OR rating_count IS DISTINCT FROM v_count);
END;
$$;
REVOKE ALL ON FUNCTION marketplace_rating_private.refresh_driver_rating(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION marketplace_rating_private.refresh_order_drivers(
  p_old_order uuid, p_new_order uuid, p_old_driver uuid DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE v_driver uuid;
BEGIN
  FOR v_driver IN
    SELECT DISTINCT driver_id
    FROM (
      SELECT a.driver_id FROM public.delivery_assignments a
      WHERE a.order_id IN (p_old_order, p_new_order) AND a.status = 'COMPLETED'
      UNION ALL SELECT p_old_driver WHERE p_old_driver IS NOT NULL
    ) affected
    ORDER BY driver_id
  LOOP
    PERFORM marketplace_rating_private.refresh_driver_rating(v_driver);
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION marketplace_rating_private.refresh_order_drivers(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;

-- These privileged functions are trigger-only, not user-callable RPCs. The
-- caller's existing order/assignment permissions govern changes to source rows.
CREATE OR REPLACE FUNCTION marketplace_rating_private.on_order_rating_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.delivery_rating IS NOT NULL AND NOT NEW.is_hidden THEN
      PERFORM marketplace_rating_private.refresh_order_drivers(NULL, NEW.order_id);
    END IF;
  ELSIF TG_OP = 'DELETE' THEN
    IF OLD.delivery_rating IS NOT NULL AND NOT OLD.is_hidden THEN
      PERFORM marketplace_rating_private.refresh_order_drivers(OLD.order_id, NULL);
    END IF;
  ELSIF (OLD.order_id, OLD.delivery_rating, OLD.is_hidden)
       IS DISTINCT FROM (NEW.order_id, NEW.delivery_rating, NEW.is_hidden) THEN
    PERFORM marketplace_rating_private.refresh_order_drivers(OLD.order_id, NEW.order_id);
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION marketplace_rating_private.on_order_rating_change() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION marketplace_rating_private.on_assignment_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_old_order uuid;
  v_new_order uuid;
  v_old_driver uuid;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    IF OLD.status = 'COMPLETED' THEN
      v_old_order := OLD.order_id;
      v_old_driver := OLD.driver_id;
    END IF;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    IF NEW.status = 'COMPLETED' THEN v_new_order := NEW.order_id; END IF;
  END IF;
  IF v_old_order IS NULL AND v_new_order IS NULL THEN RETURN NULL; END IF;
  IF TG_OP = 'UPDATE' AND
     (OLD.order_id, OLD.driver_id, OLD.status, OLD.completed_at, OLD.created_at, OLD.id)
     IS NOT DISTINCT FROM
     (NEW.order_id, NEW.driver_id, NEW.status, NEW.completed_at, NEW.created_at, NEW.id)
  THEN RETURN NULL; END IF;
  -- Normal completion of an as-yet-unrated order needs no recalculation.
  IF EXISTS (SELECT 1 FROM public.order_ratings r
             WHERE r.order_id IN (v_old_order, v_new_order)
               AND r.delivery_rating IS NOT NULL AND NOT r.is_hidden) THEN
    PERFORM marketplace_rating_private.refresh_order_drivers(v_old_order, v_new_order, v_old_driver);
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION marketplace_rating_private.on_assignment_change() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_driver_rating_from_review ON public.order_ratings;
CREATE TRIGGER trg_driver_rating_from_review
AFTER INSERT OR DELETE OR UPDATE OF order_id, delivery_rating, is_hidden ON public.order_ratings
FOR EACH ROW EXECUTE FUNCTION marketplace_rating_private.on_order_rating_change();

DROP TRIGGER IF EXISTS trg_driver_rating_from_assignment ON public.delivery_assignments;
CREATE TRIGGER trg_driver_rating_from_assignment
AFTER INSERT OR DELETE OR UPDATE OF order_id, driver_id, status, completed_at, created_at, id ON public.delivery_assignments
FOR EACH ROW EXECUTE FUNCTION marketplace_rating_private.on_assignment_change();

-- Backfill legacy ratings and clear stale totals, without modifying reviews.
DO $$
DECLARE v_driver uuid;
BEGIN
  FOR v_driver IN SELECT id FROM public.delivery_drivers ORDER BY id LOOP
    PERFORM marketplace_rating_private.refresh_driver_rating(v_driver);
  END LOOP;
END;
$$;
