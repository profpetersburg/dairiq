-- The in-app bell records the delivery arrival even when email/SMS are disabled.
-- Store only notification metadata, never the buyer's six-digit confirmation code.
CREATE TABLE public.buyer_delivery_code_notifications (
  id uuid PRIMARY KEY, -- challenge ID; independent of its lifetime
  assignment_id uuid NOT NULL REFERENCES public.delivery_assignments(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES public.marketplace_orders(id) ON DELETE CASCADE,
  buyer_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz
);
CREATE INDEX buyer_delivery_code_notifications_buyer_recent
  ON public.buyer_delivery_code_notifications(buyer_user_id,created_at DESC);
ALTER TABLE public.buyer_delivery_code_notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.buyer_delivery_code_notifications FROM PUBLIC,anon,authenticated;

-- A challenge and its in-app notification are committed together.
CREATE FUNCTION public.record_buyer_delivery_code_notification()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $$
BEGIN
  INSERT INTO public.buyer_delivery_code_notifications(id,assignment_id,order_id,buyer_user_id,created_at)
  SELECT NEW.id,a.id,o.id,o.buyer_user_id,NEW.created_at
  FROM public.delivery_assignments a JOIN public.marketplace_orders o ON o.id=a.order_id
  WHERE a.id=NEW.assignment_id AND o.buyer_user_id IS NOT NULL
  ON CONFLICT(id) DO NOTHING;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.record_buyer_delivery_code_notification() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER trg_record_buyer_delivery_code_notification
AFTER INSERT ON public.delivery_confirmation_codes FOR EACH ROW
EXECUTE FUNCTION public.record_buyer_delivery_code_notification();

-- Backfill only active deliveries. Do not produce new alerts for historical handovers.
INSERT INTO public.buyer_delivery_code_notifications(id,assignment_id,order_id,buyer_user_id,created_at)
SELECT c.id,a.id,o.id,o.buyer_user_id,c.created_at
FROM public.delivery_confirmation_codes c
JOIN public.delivery_assignments a ON a.id=c.assignment_id AND a.driver_id=c.driver_id
JOIN public.marketplace_orders o ON o.id=a.order_id
WHERE c.verified_at IS NULL AND a.status='ARRIVED' AND a.journey_stage='AT_BUYER'
  AND o.status='OUT_FOR_DELIVERY' AND o.buyer_user_id IS NOT NULL
ON CONFLICT(id) DO NOTHING;

-- Only the buyer of the order may read metadata. Code lookup remains in the
-- separate existing buyer-only active-code RPC; no code is returned here.
CREATE FUNCTION public.get_my_delivery_code_notifications()
RETURNS TABLE(id uuid,assignment_id uuid,order_id uuid,order_number text,created_at timestamptz,read_at timestamptz,status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $$
  SELECT n.id,n.assignment_id,n.order_id,o.order_number,n.created_at,n.read_at,
    CASE
      WHEN c.verified_at IS NOT NULL THEN 'CONFIRMED'
      WHEN c.id IS NOT NULL AND a.driver_id=c.driver_id AND a.order_id=o.id
        AND a.status='ARRIVED' AND a.journey_stage='AT_BUYER' AND o.status='OUT_FOR_DELIVERY' THEN 'ACTIVE'
      ELSE 'UNAVAILABLE'
    END
  FROM public.buyer_delivery_code_notifications n
  JOIN public.marketplace_orders o ON o.id=n.order_id
  JOIN public.delivery_assignments a ON a.id=n.assignment_id
  LEFT JOIN public.delivery_confirmation_codes c ON c.id=n.id AND c.assignment_id=n.assignment_id
  WHERE n.buyer_user_id=auth.uid() AND o.buyer_user_id=auth.uid() AND auth.uid() IS NOT NULL
  ORDER BY n.created_at DESC,n.id DESC
  LIMIT 50
$$;
REVOKE ALL ON FUNCTION public.get_my_delivery_code_notifications() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.get_my_delivery_code_notifications() TO authenticated;

CREATE FUNCTION public.mark_my_delivery_code_notification_read(p_notification_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN false; END IF;
  UPDATE public.buyer_delivery_code_notifications n SET read_at=coalesce(n.read_at,now())
  WHERE n.id=p_notification_id AND n.buyer_user_id=auth.uid()
    AND EXISTS(SELECT 1 FROM public.marketplace_orders o WHERE o.id=n.order_id AND o.buyer_user_id=auth.uid());
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.mark_my_delivery_code_notification_read(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.mark_my_delivery_code_notification_read(uuid) TO authenticated;
