-- Run against staging with an existing visible delivery rating and completed assignment.
-- All test mutations are rolled back in a subtransaction. No fixture IDs are hard-coded.
DO $test$
DECLARE
  v_review public.order_ratings%ROWTYPE;
  v_assignment public.delivery_assignments%ROWTYPE;
  v_driver public.delivery_drivers%ROWTYPE;
  v_other public.delivery_drivers%ROWTYPE;
  v_new_rating smallint;
  v_current_count integer;
  v_current_avg numeric;
  v_expected_avg numeric;
BEGIN
  SELECT r.* INTO STRICT v_review FROM public.order_ratings r
  WHERE NOT r.is_hidden AND r.delivery_rating IS NOT NULL
  AND EXISTS (SELECT 1 FROM public.delivery_assignments a WHERE a.order_id=r.order_id AND a.status='COMPLETED')
  ORDER BY r.created_at LIMIT 1;
  SELECT a.* INTO STRICT v_assignment FROM public.delivery_assignments a
  WHERE a.order_id=v_review.order_id AND a.status='COMPLETED'
  ORDER BY a.completed_at DESC NULLS LAST,a.created_at DESC,a.id DESC LIMIT 1;
  SELECT * INTO STRICT v_driver FROM public.delivery_drivers WHERE id=v_assignment.driver_id;
  IF v_driver.rating_count < 1 OR v_driver.rating_avg IS NULL THEN RAISE EXCEPTION 'backfill failed'; END IF;
  SELECT d.* INTO v_other FROM public.delivery_drivers d WHERE d.id<>v_driver.id ORDER BY d.id LIMIT 1;
  v_new_rating:=CASE WHEN v_review.delivery_rating=1 THEN 5 ELSE 1 END;
  -- Each mutation is isolated in the subtransaction; the sentinel rolls it all back.
  BEGIN
    UPDATE public.order_ratings SET rating=CASE WHEN rating=1 THEN 5 ELSE 1 END WHERE id=v_review.id;
    IF NOT EXISTS(SELECT 1 FROM public.delivery_drivers WHERE id=v_driver.id AND rating_count=v_driver.rating_count AND rating_avg=v_driver.rating_avg) THEN RAISE EXCEPTION 'product review changed driver rating'; END IF;
    UPDATE public.order_ratings SET delivery_rating=v_new_rating WHERE id=v_review.id;
    SELECT count(*)::integer,round(avg(r.delivery_rating),2) INTO v_current_count,v_expected_avg
    FROM public.order_ratings r JOIN LATERAL (
      SELECT a.driver_id FROM public.delivery_assignments a WHERE a.order_id=r.order_id AND a.status='COMPLETED' ORDER BY a.completed_at DESC NULLS LAST,a.created_at DESC,a.id DESC LIMIT 1
    ) a ON a.driver_id=v_driver.id WHERE NOT r.is_hidden AND r.delivery_rating IS NOT NULL;
    IF NOT EXISTS(SELECT 1 FROM public.delivery_drivers WHERE id=v_driver.id AND rating_count=v_current_count AND rating_avg IS NOT DISTINCT FROM v_expected_avg) THEN RAISE EXCEPTION 'edit failed'; END IF;
    UPDATE public.order_ratings SET is_hidden=true WHERE id=v_review.id;
    IF NOT EXISTS(SELECT 1 FROM public.delivery_drivers WHERE id=v_driver.id AND rating_count=v_driver.rating_count-1 AND (rating_count>0 OR rating_avg IS NULL)) THEN RAISE EXCEPTION 'hide failed'; END IF;
    UPDATE public.order_ratings SET is_hidden=false,delivery_rating=v_review.delivery_rating WHERE id=v_review.id;
    IF NOT EXISTS(SELECT 1 FROM public.delivery_drivers WHERE id=v_driver.id AND rating_count=v_driver.rating_count AND rating_avg=v_driver.rating_avg) THEN RAISE EXCEPTION 'restore failed'; END IF;
    UPDATE public.order_ratings SET delivery_rating=NULL WHERE id=v_review.id;
    IF NOT EXISTS(SELECT 1 FROM public.delivery_drivers WHERE id=v_driver.id AND rating_count=v_driver.rating_count-1) THEN RAISE EXCEPTION 'null delivery rating failed'; END IF;
    UPDATE public.order_ratings SET delivery_rating=v_review.delivery_rating WHERE id=v_review.id;
    DELETE FROM public.order_ratings WHERE id=v_review.id;
    IF NOT EXISTS(SELECT 1 FROM public.delivery_drivers WHERE id=v_driver.id AND rating_count=v_driver.rating_count-1) THEN RAISE EXCEPTION 'delete failed'; END IF;
    INSERT INTO public.order_ratings SELECT (v_review).*;
    IF NOT EXISTS(SELECT 1 FROM public.delivery_drivers WHERE id=v_driver.id AND rating_count=v_driver.rating_count AND rating_avg=v_driver.rating_avg) THEN RAISE EXCEPTION 'insert failed'; END IF;
    IF v_other.id IS NOT NULL AND (SELECT count(*) FROM public.delivery_assignments WHERE order_id=v_review.order_id AND status='COMPLETED')=1 THEN
      UPDATE public.delivery_assignments SET driver_id=v_other.id WHERE id=v_assignment.id;
      IF NOT EXISTS(SELECT 1 FROM public.delivery_drivers WHERE id=v_driver.id AND rating_count=v_driver.rating_count-1) OR NOT EXISTS(SELECT 1 FROM public.delivery_drivers WHERE id=v_other.id AND rating_count=v_other.rating_count+1) THEN RAISE EXCEPTION 'reassignment failed'; END IF;
      UPDATE public.delivery_assignments SET driver_id=v_driver.id WHERE id=v_assignment.id;
      IF NOT EXISTS(SELECT 1 FROM public.delivery_drivers WHERE id=v_driver.id AND rating_count=v_driver.rating_count AND rating_avg=v_driver.rating_avg) OR NOT EXISTS(SELECT 1 FROM public.delivery_drivers WHERE id=v_other.id AND rating_count=v_other.rating_count AND rating_avg IS NOT DISTINCT FROM v_other.rating_avg) THEN RAISE EXCEPTION 'reassignment restore failed'; END IF;
    END IF;
    RAISE SQLSTATE 'ZR001' USING MESSAGE='rollback regression mutations';
  EXCEPTION WHEN SQLSTATE 'ZR001' THEN NULL;
  END;
  IF NOT EXISTS(SELECT 1 FROM public.order_ratings WHERE id=v_review.id AND rating=v_review.rating AND delivery_rating=v_review.delivery_rating AND is_hidden=v_review.is_hidden) THEN RAISE EXCEPTION 'review rollback failed'; END IF;
  PERFORM set_config('request.jwt.claim.sub',v_driver.user_id::text,true);
  SELECT rating_count,avg_rating INTO v_current_count,v_current_avg FROM public.driver_earnings_summary();
  IF v_current_count IS DISTINCT FROM v_driver.rating_count OR v_current_avg IS DISTINCT FROM v_driver.rating_avg THEN RAISE EXCEPTION 'earnings summary mismatch'; END IF;
END;
$test$;
