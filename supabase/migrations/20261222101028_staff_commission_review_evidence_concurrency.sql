-- Require the exact payment evidence shown to the reviewer, not a newer undisplayed version.
CREATE OR REPLACE FUNCTION staff_acquisition.commission_evidence(p_type text,p_ids uuid[])
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('eventId',e.id,'payments',
   CASE WHEN p_type='farmer' THEN coalesce((
     SELECT jsonb_agg(jsonb_build_object('id',p.id,'provider',p.provider,'reference',CASE WHEN lower(p.provider)='paystack' THEN p.paystack_reference WHEN lower(p.provider)='mpesa' THEN p.mpesa_receipt_number ELSE p.provider_ref END,'providerReference',p.provider_ref,
       'amountMinor',round(p.amount*100)::bigint,'verifiedAt',to_char(p.completed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) ORDER BY p.id)
     FROM public.payments p WHERE p.id=e.id),'[]'::jsonb)
   WHEN p_type IN ('driver','supplier') THEN coalesce((
     SELECT jsonb_agg(jsonb_build_object('id',p.id,'provider',p.provider,'reference',p.provider_ref,
       'amountMinor',round(p.amount*100)::bigint,'walletMinor',round(o.wallet_applied_amount*100)::bigint,
       'orderTotalMinor',round(o.total_amount*100)::bigint,'verifiedAt',to_char(p.verified_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) ORDER BY p.id)
     FROM public.marketplace_orders o JOIN public.marketplace_payments p ON p.id=o.payment_id WHERE o.id=e.id),'[]'::jsonb)
   WHEN p_type='vet' THEN coalesce((
     SELECT jsonb_agg(jsonb_build_object('id',p.id,'provider',p.provider,'reference',p.provider_reference,
       'amountMinor',round(p.amount*100)::bigint,'verifiedAt',to_char(p.confirmed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) ORDER BY p.id)
     FROM public.vet_consultation_invoices i JOIN public.vet_payment_transactions p ON p.invoice_id=i.id
       WHERE i.consultation_id=e.id AND i.status='PAID' AND i.currency='KES' AND p.status='SUCCEEDED' AND p.currency=i.currency
         AND p.amount=i.gross_amount AND p.provider IN ('PAYSTACK','MPESA') AND nullif(btrim(p.provider_reference),'') IS NOT NULL
         AND lower(coalesce(p.provider_payload->>'domain','unknown'))<>'test'
         AND lower(coalesce(p.provider_payload->'data'->>'domain','unknown'))<>'test'),'[]'::jsonb)
   ELSE '[]'::jsonb END) ORDER BY e.ord),'[]'::jsonb)
 FROM unnest(p_ids) WITH ORDINALITY e(id,ord);
$$;
REVOKE ALL ON FUNCTION staff_acquisition.commission_evidence(text,uuid[]) FROM PUBLIC,anon,authenticated,service_role;


DROP FUNCTION public.staff_admin_approve_commission_earning(text,uuid,jsonb,boolean,text);
CREATE FUNCTION public.staff_admin_approve_commission_earning(p_type text,p_subject_id uuid,p_reconciliations jsonb,p_live_attested boolean,p_reason text,p_expected_evidence jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=staff_acquisition.require_staff_admin(); s staff_acquisition.commission_review_snapshots;
  owner_id uuid; owner_auth uuid; details jsonb; earning uuid; rule staff_acquisition.rule_versions;
BEGIN
  SELECT * INTO s FROM staff_acquisition.commission_review_snapshots WHERE acquisition_type=p_type AND subject_id=p_subject_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unknown review snapshot' USING ERRCODE='22023'; END IF;
  SELECT a.staff_id,d.auth_user_id INTO owner_id,owner_auth FROM staff_acquisition.attributions a
    JOIN staff_acquisition.staff_directory d ON d.id=a.staff_id WHERE a.acquisition_type=p_type AND a.subject_id=p_subject_id;
  IF owner_id IS NULL OR owner_auth=actor THEN RAISE EXCEPTION 'Self-approval prohibited' USING ERRCODE='42501'; END IF;
  SELECT id INTO earning FROM staff_acquisition.commission_earnings WHERE acquisition_type=p_type AND subject_id=p_subject_id;
  IF FOUND THEN RETURN earning; END IF;
  SELECT * INTO rule FROM staff_acquisition.rule_versions WHERE id=s.rule_id;
  IF NOT FOUND OR rule.acquisition_type<>p_type OR rule.version<>s.rule_version OR rule.threshold<>s.threshold OR
    rule.activation_share_bps<>10000 OR rule.rate_bps IS DISTINCT FROM s.rate_bps OR rule.fixed_minor IS DISTINCT FROM s.fixed_minor
    OR (s.fixed_minor IS NOT NULL AND s.fixed_minor<>s.estimated_minor)
    OR NOT EXISTS(SELECT FROM staff_acquisition.commission_rule_authorizations WHERE rule_id=s.rule_id)
  THEN RAISE EXCEPTION 'Exact rate version is not authorized' USING ERRCODE='22023'; END IF;
  IF p_live_attested IS DISTINCT FROM true OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 3 AND 500
    OR p_reconciliations IS NULL OR jsonb_typeof(p_reconciliations)<>'object' THEN
    RAISE EXCEPTION 'Verified live payment attestation and reason required' USING ERRCODE='22023';
  END IF;
  IF (SELECT count(*) FROM jsonb_each(p_reconciliations))<>s.threshold OR EXISTS (
    SELECT FROM unnest(s.evidence_ids) e(id) WHERE jsonb_typeof(p_reconciliations->e.id::text) IS DISTINCT FROM 'string'
      OR length(btrim(p_reconciliations->>e.id::text)) NOT BETWEEN 3 AND 250)
  THEN RAISE EXCEPTION 'Exactly one external reconciliation reference per qualifying event required' USING ERRCODE='22023'; END IF;
  IF NOT staff_acquisition.commission_snapshot_current(p_type,p_subject_id) THEN RAISE EXCEPTION 'Commercial evidence changed or is no longer eligible' USING ERRCODE='22023'; END IF;
  details:=staff_acquisition.commission_evidence(p_type,s.evidence_ids);
  IF p_expected_evidence IS DISTINCT FROM details THEN RAISE EXCEPTION 'Payment evidence changed since review; reload' USING ERRCODE='40001'; END IF;
  IF EXISTS(SELECT FROM jsonb_array_elements(details) e WHERE jsonb_array_length(e->'payments')=0) THEN
    RAISE EXCEPTION 'Payment evidence unavailable' USING ERRCODE='22023';
  END IF;
  INSERT INTO staff_acquisition.commission_earnings(acquisition_type,subject_id,staff_id,rule_id,amount_minor,evidence_snapshot,reconciliations,reason,approved_by)
    VALUES(p_type,p_subject_id,owner_id,s.rule_id,s.estimated_minor,details,p_reconciliations,btrim(p_reason),actor) RETURNING id INTO earning;
  INSERT INTO staff_acquisition.admin_audit(actor_id,staff_id,action,detail) VALUES(actor,owner_id,'commission_earning_approved',
    jsonb_build_object('earning_id',earning,'rule_id',s.rule_id,'amount_minor',s.estimated_minor,'reason',btrim(p_reason)));
  RETURN earning;
END;
$$;


REVOKE ALL ON FUNCTION public.staff_admin_approve_commission_earning(text,uuid,jsonb,boolean,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staff_admin_approve_commission_earning(text,uuid,jsonb,boolean,text,jsonb) TO authenticated;
