-- Issue #216: read-only commercial qualification and non-payable review snapshots.
-- All rule versions remain draft. No earnings, approvals, payment or transfer writers.
CREATE VIEW staff_acquisition.eligible_marketplace_orders WITH (security_invoker=true) AS
SELECT o.id,o.supplier_id,o.buyer_user_id,o.fulfilment_method,o.created_at,o.delivered_at,p.verified_at
FROM public.marketplace_orders o
JOIN public.marketplace_payments p ON p.id=o.payment_id AND p.order_id=o.id
  AND p.supplier_id=o.supplier_id AND p.buyer_user_id=o.buyer_user_id AND p.currency=o.currency
WHERE o.status='DELIVERED' AND o.delivered_at IS NOT NULL AND o.currency='KES' AND o.total_amount>0
  AND o.cancelled_at IS NULL AND o.refunded_at IS NULL AND coalesce(o.refund_amount,0)=0
  AND o.disputed_at IS NULL AND p.status='SUCCEEDED' AND p.verified_at IS NOT NULL
  AND NOT EXISTS(SELECT FROM public.marketplace_refund_cases c WHERE c.order_id=o.id AND c.status NOT IN ('REJECTED','CANCELLED'))
  AND NOT EXISTS(SELECT FROM public.marketplace_payments r WHERE r.order_id=o.id AND r.status IN ('REFUNDED','PARTIALLY_REFUNDED'))
  AND NOT EXISTS(SELECT FROM public.marketplace_wallet_transactions w WHERE w.order_id=o.id AND w.transaction_type='CREDIT')
  AND o.wallet_applied_amount BETWEEN 0 AND o.total_amount
  AND (o.wallet_applied_amount=0 OR EXISTS(
    SELECT FROM public.marketplace_wallet_transactions w WHERE w.order_id=o.id AND w.buyer_user_id=o.buyer_user_id
      AND w.currency=o.currency AND w.transaction_type='DEBIT' AND w.amount=o.wallet_applied_amount
      AND w.idempotency_key='order-wallet:'||o.id::text))
  AND ((o.wallet_applied_amount=o.total_amount AND p.method='WALLET' AND p.verification_source='WALLET'
       AND p.provider='internal' AND p.amount=o.total_amount)
    OR (o.wallet_applied_amount<o.total_amount AND p.method IN ('MPESA','CARD')
      AND lower(p.provider) IN ('paystack','mpesa') AND nullif(btrim(p.provider_ref),'') IS NOT NULL
      AND p.verification_source IN ('CALLBACK','SERVER_QUERY') AND p.amount=o.total_amount-o.wallet_applied_amount
      AND lower(coalesce(p.raw_callback->>'domain','unknown'))<>'test'
      AND lower(coalesce(p.raw_callback->'data'->>'domain','unknown'))<>'test'));
REVOKE ALL ON staff_acquisition.eligible_marketplace_orders FROM PUBLIC,anon,authenticated,service_role;

CREATE VIEW staff_acquisition.qualified_activity WITH (security_invoker=true) AS
-- Never skip a refunded/invalid first payment in favour of a subsequent renewal.
SELECT a.acquisition_type,a.subject_id,a.staff_id,p.id AS event_id,p.completed_at AS event_at,
       round(p.amount*100)::bigint AS amount_minor
FROM staff_acquisition.attributions a
JOIN public.organisations o ON o.id=a.subject_id
JOIN LATERAL (
  SELECT p0.* FROM public.payments p0 WHERE p0.org_id=a.subject_id AND p0.amount>0
    AND (p0.completed_at IS NOT NULL OR upper(p0.status) IN ('COMPLETED','REFUNDED','PARTIALLY_REFUNDED','REVERSED','CHARGEBACK'))
  ORDER BY coalesce(p0.completed_at,p0.created_at,'infinity'::timestamptz),p0.id LIMIT 1
) p ON true
JOIN public.org_subscriptions sub ON sub.id=p.subscription_id AND sub.org_id=o.id
WHERE a.acquisition_type='farmer' AND p.status='COMPLETED' AND p.plan_id IS NOT NULL
  AND p.currency='KES' AND p.completed_at>=a.attributed_at AND p.created_at>=a.attributed_at
  AND ((lower(p.provider)='paystack' AND nullif(btrim(p.paystack_reference),'') IS NOT NULL AND nullif(btrim(p.provider_ref),'') IS NOT NULL)
    OR (lower(p.provider)='mpesa' AND p.result_code=0 AND nullif(btrim(p.mpesa_receipt_number),'') IS NOT NULL))

UNION ALL
SELECT a.acquisition_type,a.subject_id,a.staff_id,o.id,greatest(o.delivered_at,o.verified_at),0::bigint
FROM staff_acquisition.attributions a
JOIN public.suppliers s ON s.id=a.subject_id AND s.status='APPROVED'
  AND (s.verification_expires_at IS NULL OR s.verification_expires_at>now())
JOIN staff_acquisition.eligible_marketplace_orders o ON o.supplier_id=s.id
WHERE a.acquisition_type='supplier' AND o.buyer_user_id<>s.user_id
  AND o.created_at>=a.attributed_at AND o.delivered_at>=a.attributed_at AND o.verified_at>=a.attributed_at

UNION ALL
SELECT a.acquisition_type,a.subject_id,a.staff_id,o.id,greatest(o.delivered_at,o.verified_at,min(d.completed_at)),0::bigint
FROM staff_acquisition.attributions a
JOIN public.delivery_drivers dr ON dr.id=a.subject_id AND dr.verification_status='VERIFIED'
  AND dr.is_active AND (dr.verification_expires_at IS NULL OR dr.verification_expires_at>now())
JOIN public.delivery_assignments d ON d.driver_id=dr.id AND d.status='COMPLETED' AND d.journey_stage='COMPLETED'
JOIN staff_acquisition.eligible_marketplace_orders o ON o.id=d.order_id AND o.supplier_id=d.supplier_id
WHERE a.acquisition_type='driver' AND o.fulfilment_method='DELIVERY' AND o.buyer_user_id<>dr.user_id
  AND o.created_at>=a.attributed_at AND d.created_at>=a.attributed_at AND d.completed_at>=a.attributed_at
  AND o.delivered_at>=a.attributed_at AND o.verified_at>=a.attributed_at
  AND EXISTS(SELECT FROM public.delivery_confirmation_codes c WHERE c.assignment_id=d.id
    AND c.driver_id=dr.id AND c.verified_at>=a.attributed_at)
GROUP BY a.acquisition_type,a.subject_id,a.staff_id,o.id,o.delivered_at,o.verified_at

UNION ALL
SELECT a.acquisition_type,a.subject_id,a.staff_id,c.id,greatest(c.completed_at,min(p.confirmed_at)),0::bigint
FROM staff_acquisition.attributions a
JOIN public.veterinarian_profiles v ON v.id=a.subject_id AND v.verification_status='APPROVED'
JOIN public.vet_consultations c ON c.veterinarian_user_id=v.user_id AND c.status='COMPLETED'
JOIN public.farms f ON f.id=c.farm_id AND f.user_id<>v.user_id
JOIN public.vet_consultation_invoices i ON i.consultation_id=c.id AND i.farm_id=c.farm_id AND i.veterinarian_user_id=v.user_id
  AND i.status='PAID' AND i.currency='KES' AND i.paid_at IS NOT NULL
JOIN public.vet_payment_transactions p ON p.invoice_id=i.id AND p.status='SUCCEEDED' AND p.currency=i.currency
  AND p.amount=i.gross_amount AND p.provider IN ('PAYSTACK','MPESA') AND nullif(btrim(p.provider_reference),'') IS NOT NULL
WHERE a.acquisition_type='vet' AND c.created_at>=a.attributed_at AND c.completed_at>=a.attributed_at
  AND i.paid_at>=a.attributed_at AND p.confirmed_at>=a.attributed_at
  AND lower(coalesce(p.provider_payload->>'domain','unknown'))<>'test'
  AND lower(coalesce(p.provider_payload->'data'->>'domain','unknown'))<>'test'
  AND NOT EXISTS(SELECT FROM public.vet_consultation_invoices i2 WHERE i2.consultation_id=c.id AND
      (i2.status='REFUNDED' OR EXISTS(SELECT FROM public.vet_payment_transactions p2 WHERE p2.invoice_id=i2.id AND p2.status='REFUNDED')))
GROUP BY a.acquisition_type,a.subject_id,a.staff_id,c.id,c.completed_at;
REVOKE ALL ON staff_acquisition.qualified_activity FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION staff_acquisition.calculate_commission_preview(p_staff_id uuid)
RETURNS TABLE(acquisition_type text,subject_id uuid,rule_id uuid,rule_version integer,threshold integer,
  rate_bps integer,fixed_minor bigint,progress bigint,estimated_minor bigint,evidence_ids uuid[])
LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT a.acquisition_type,a.subject_id,r.id,r.version,r.threshold,r.rate_bps,r.fixed_minor,
    coalesce(e.progress,0),
    CASE WHEN e.progress>=r.threshold AND r.activation_share_bps=10000 THEN
      CASE WHEN r.fixed_minor IS NOT NULL THEN r.fixed_minor
        ELSE round(e.first_amount::numeric*r.rate_bps/10000)::bigint END
      ELSE 0::bigint END,
    coalesce(e.ids[1:r.threshold],ARRAY[]::uuid[])
  FROM staff_acquisition.attributions a
  JOIN LATERAL (SELECT v.* FROM staff_acquisition.rule_versions v WHERE v.acquisition_type=a.acquisition_type
    AND v.approval_state='draft' ORDER BY v.version DESC LIMIT 1) r ON true
  LEFT JOIN LATERAL (
    SELECT count(*) AS progress,(array_agg(q.amount_minor ORDER BY q.event_at,q.event_id))[1] AS first_amount,
      array_agg(q.event_id ORDER BY q.event_at,q.event_id) AS ids
    FROM staff_acquisition.qualified_activity q WHERE q.acquisition_type=a.acquisition_type AND q.subject_id=a.subject_id AND q.event_at<=now()
  ) e ON true
  WHERE a.staff_id=p_staff_id;
$$;
REVOKE ALL ON FUNCTION staff_acquisition.calculate_commission_preview(uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Immutable, non-payable snapshots may be captured by a verified Super Admin.
CREATE TABLE staff_acquisition.commission_review_snapshots (
  acquisition_type text NOT NULL,
  subject_id uuid NOT NULL,
  rule_id uuid NOT NULL REFERENCES staff_acquisition.rule_versions(id) ON DELETE RESTRICT,
  rule_version integer NOT NULL,
  threshold integer NOT NULL CHECK(threshold>0),
  rate_bps integer,
  fixed_minor bigint,
  estimated_minor bigint NOT NULL CHECK(estimated_minor>0),
  currency text NOT NULL DEFAULT 'KES' CHECK(currency='KES'),
  evidence_ids uuid[] NOT NULL,
  captured_by uuid NOT NULL,
  captured_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(acquisition_type,subject_id),
  FOREIGN KEY(acquisition_type,subject_id) REFERENCES staff_acquisition.attributions(acquisition_type,subject_id) ON DELETE RESTRICT,
  CHECK(cardinality(evidence_ids)=threshold),
  CHECK(num_nonnulls(rate_bps,fixed_minor)=1)
);
ALTER TABLE staff_acquisition.commission_review_snapshots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON staff_acquisition.commission_review_snapshots FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION staff_acquisition.commission_preview_summary(p_staff_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
  WITH preview AS (SELECT * FROM staff_acquisition.calculate_commission_preview(p_staff_id)),
  snapshots AS (
    SELECT s.*,
      NOT EXISTS(SELECT FROM unnest(s.evidence_ids) e(id) WHERE NOT EXISTS(
        SELECT FROM staff_acquisition.qualified_activity q WHERE q.acquisition_type=s.acquisition_type
          AND q.subject_id=s.subject_id AND q.event_id=e.id AND q.event_at<=now()
          AND (s.rate_bps IS NULL OR round(q.amount_minor::numeric*s.rate_bps/10000)=s.estimated_minor))) AS evidence_current
    FROM staff_acquisition.commission_review_snapshots s JOIN staff_acquisition.attributions a USING(acquisition_type,subject_id)
    WHERE a.staff_id=p_staff_id
  ), kinds AS (SELECT unnest(ARRAY['farmer','driver','vet','supplier']) AS kind)
  SELECT jsonb_build_object('currency','KES','payable',false,
    'estimatedMinor',coalesce((SELECT sum(estimated_minor) FROM preview),0),
    'snapshotMinor',coalesce((SELECT sum(estimated_minor) FROM snapshots WHERE evidence_current),0),
    'snapshotCount',(SELECT count(*) FROM snapshots),
    'staleSnapshots',(SELECT count(*) FROM snapshots WHERE NOT evidence_current),
    'types',(SELECT jsonb_agg(jsonb_build_object('type',k.kind,
      'referred',(SELECT count(*) FROM preview p WHERE p.acquisition_type=k.kind),
      'qualified',(SELECT count(*) FROM preview p WHERE p.acquisition_type=k.kind AND p.estimated_minor>0),
      'eligibleEvents',coalesce((SELECT sum(p.progress) FROM preview p WHERE p.acquisition_type=k.kind),0),
      'threshold',(SELECT threshold FROM staff_acquisition.rule_versions r WHERE r.acquisition_type=k.kind ORDER BY version DESC LIMIT 1),
      'estimatedMinor',coalesce((SELECT sum(p.estimated_minor) FROM preview p WHERE p.acquisition_type=k.kind),0)
    ) ORDER BY k.kind) FROM kinds k));
$$;
REVOKE ALL ON FUNCTION staff_acquisition.commission_preview_summary(uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.staff_admin_commission_preview(p_staff_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM staff_acquisition.require_staff_admin();
  IF NOT EXISTS(SELECT FROM staff_acquisition.staff_directory WHERE id=p_staff_id) THEN
    RAISE EXCEPTION 'Unknown staff record' USING ERRCODE='22023';
  END IF;
  RETURN staff_acquisition.commission_preview_summary(p_staff_id);
END;
$$;

CREATE FUNCTION public.staff_admin_capture_commission_review(p_staff_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=staff_acquisition.require_staff_admin(); captured integer;
BEGIN
  IF NOT EXISTS(SELECT FROM staff_acquisition.staff_directory WHERE id=p_staff_id) THEN
    RAISE EXCEPTION 'Unknown staff record' USING ERRCODE='22023';
  END IF;
  INSERT INTO staff_acquisition.commission_review_snapshots(acquisition_type,subject_id,rule_id,rule_version,threshold,
    rate_bps,fixed_minor,estimated_minor,evidence_ids,captured_by)
  SELECT acquisition_type,subject_id,rule_id,rule_version,threshold,rate_bps,fixed_minor,estimated_minor,evidence_ids,actor
    FROM staff_acquisition.calculate_commission_preview(p_staff_id) WHERE estimated_minor>0
  ON CONFLICT(acquisition_type,subject_id) DO NOTHING;
  GET DIAGNOSTICS captured=ROW_COUNT;
  RETURN jsonb_build_object('captured',captured,'summary',staff_acquisition.commission_preview_summary(p_staff_id));
END;
$$;
REVOKE ALL ON FUNCTION public.staff_admin_commission_preview(uuid),public.staff_admin_capture_commission_review(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staff_admin_commission_preview(uuid),public.staff_admin_capture_commission_review(uuid) TO authenticated;

CREATE FUNCTION public.get_my_staff_commission_preview()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE staff_id uuid;
BEGIN
  IF public.get_my_staff_workspace()->>'status' IS DISTINCT FROM 'ready' THEN
    RAISE EXCEPTION 'Verified staff session required' USING ERRCODE='42501';
  END IF;
  SELECT id INTO staff_id FROM staff_acquisition.staff_directory WHERE auth_user_id=auth.uid() AND status='active';
  IF staff_id IS NULL THEN RAISE EXCEPTION 'Verified staff session required' USING ERRCODE='42501'; END IF;
  RETURN staff_acquisition.commission_preview_summary(staff_id);
END;
$$;
REVOKE ALL ON FUNCTION public.get_my_staff_commission_preview() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.get_my_staff_commission_preview() TO authenticated;
