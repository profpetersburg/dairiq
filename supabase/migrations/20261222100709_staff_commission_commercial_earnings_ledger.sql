-- Issue #216: commercial attestation, immutable approved earnings, held and reversed earnings.
-- Staging slice: no payout or money movement writers.
CREATE TABLE staff_acquisition.commission_rule_authorizations (
  rule_id uuid PRIMARY KEY REFERENCES staff_acquisition.rule_versions(id) ON DELETE RESTRICT,
  authorized_by uuid NOT NULL,
  authorized_at timestamptz NOT NULL DEFAULT now(),
  reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 3 AND 500)
);
CREATE TABLE staff_acquisition.commission_earnings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  acquisition_type text NOT NULL,
  subject_id uuid NOT NULL,
  staff_id uuid NOT NULL REFERENCES staff_acquisition.staff_directory(id) ON DELETE RESTRICT,
  rule_id uuid NOT NULL REFERENCES staff_acquisition.commission_rule_authorizations(rule_id) ON DELETE RESTRICT,
  amount_minor bigint NOT NULL CHECK(amount_minor>0),
  currency text NOT NULL DEFAULT 'KES' CHECK(currency='KES'),
  evidence_snapshot jsonb NOT NULL CHECK(jsonb_typeof(evidence_snapshot)='array'),
  reconciliations jsonb NOT NULL CHECK(jsonb_typeof(reconciliations)='object'),
  reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 3 AND 500),
  approved_at timestamptz NOT NULL DEFAULT now(),
  approved_by uuid NOT NULL,
  UNIQUE(acquisition_type,subject_id),
  FOREIGN KEY(acquisition_type,subject_id) REFERENCES staff_acquisition.commission_review_snapshots(acquisition_type,subject_id) ON DELETE RESTRICT
);
CREATE INDEX staff_commission_earnings_by_staff ON staff_acquisition.commission_earnings(staff_id,approved_at DESC);
CREATE TABLE staff_acquisition.commission_reversals (
  earning_id uuid PRIMARY KEY REFERENCES staff_acquisition.commission_earnings(id) ON DELETE RESTRICT,
  reversed_at timestamptz NOT NULL DEFAULT now(),
  reversed_by uuid NOT NULL,
  reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 3 AND 500)
);
ALTER TABLE staff_acquisition.commission_rule_authorizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_acquisition.commission_earnings ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_acquisition.commission_reversals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON staff_acquisition.commission_rule_authorizations,staff_acquisition.commission_earnings,staff_acquisition.commission_reversals FROM PUBLIC,anon,authenticated,service_role;

ALTER TABLE staff_acquisition.admin_audit DROP CONSTRAINT admin_audit_action_check;
ALTER TABLE staff_acquisition.admin_audit ADD CONSTRAINT admin_audit_action_check CHECK(action IN (
  'provision','deactivate','identity_removed','cutoff_changed','invite','activate','invitation_revealed','invitation_replaced',
  'commission_rule_created','commission_rule_authorized','commission_earning_approved','commission_earning_reversed'));

-- Explicit authorization of an immutable version, separate from the draft editor.
CREATE FUNCTION public.staff_admin_authorize_commission_rule(p_rule_id uuid,p_reason text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=staff_acquisition.require_staff_admin(); added integer;
BEGIN
  IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 3 AND 500 OR NOT EXISTS (
    SELECT FROM staff_acquisition.rule_versions r WHERE r.id=p_rule_id AND r.activation_share_bps=10000
      AND ((r.acquisition_type='farmer' AND r.threshold=1 AND r.rate_bps IS NOT NULL AND r.fixed_minor IS NULL)
        OR (r.acquisition_type<>'farmer' AND r.rate_bps IS NULL AND r.fixed_minor IS NOT NULL)))
  THEN RAISE EXCEPTION 'Invalid rule or authorization reason' USING ERRCODE='22023'; END IF;
  INSERT INTO staff_acquisition.commission_rule_authorizations(rule_id,authorized_by,reason)
    VALUES(p_rule_id,actor,btrim(p_reason)) ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS added=ROW_COUNT;
  IF added=1 THEN INSERT INTO staff_acquisition.admin_audit(actor_id,action,detail)
    VALUES(actor,'commission_rule_authorized',jsonb_build_object('rule_id',p_rule_id,'reason',btrim(p_reason))); END IF;
  RETURN added=1;
END;
$$;
CREATE OR REPLACE FUNCTION public.staff_admin_commission_rules()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM staff_acquisition.require_staff_admin();
  RETURN coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.acquisition_type,t.version DESC)
    FROM (SELECT * FROM (SELECT r.id,r.acquisition_type,r.version,r.qualifying_event,r.threshold,r.rate_bps,r.fixed_minor,
      r.created_at,r.approval_state,r.activation_share_bps,(a.rule_id IS NOT NULL) AS authorized,a.authorized_at,
      row_number() OVER(PARTITION BY r.acquisition_type ORDER BY r.version DESC) AS recency
      FROM staff_acquisition.rule_versions r LEFT JOIN staff_acquisition.commission_rule_authorizations a ON a.rule_id=r.id) v WHERE recency<=10) t),'[]'::jsonb);
END;
$$;

-- Exact source references and amounts for reconciliation; no provider payloads/secrets are exposed.
CREATE FUNCTION staff_acquisition.commission_evidence(p_type text,p_ids uuid[])
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('eventId',e.id,'payments',
   CASE WHEN p_type='farmer' THEN coalesce((
     SELECT jsonb_agg(jsonb_build_object('id',p.id,'provider',p.provider,'reference',coalesce(nullif(p.paystack_reference,''),nullif(p.mpesa_receipt_number,''),p.provider_ref),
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

CREATE FUNCTION staff_acquisition.commission_snapshot_current(p_type text,p_subject uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT coalesce((SELECT cardinality(s.evidence_ids)=s.threshold AND
    NOT EXISTS(SELECT FROM unnest(s.evidence_ids) e(id) WHERE NOT EXISTS(
      SELECT FROM staff_acquisition.qualified_activity q WHERE q.acquisition_type=s.acquisition_type
        AND q.subject_id=s.subject_id AND q.event_id=e.id AND q.event_at<=now()
        AND (s.rate_bps IS NULL OR round(q.amount_minor::numeric*s.rate_bps/10000)=s.estimated_minor)))
   FROM staff_acquisition.commission_review_snapshots s WHERE s.acquisition_type=p_type AND s.subject_id=p_subject),false);
$$;
REVOKE ALL ON FUNCTION staff_acquisition.commission_snapshot_current(text,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.staff_admin_approve_commission_earning(p_type text,p_subject_id uuid,p_reconciliations jsonb,p_live_attested boolean,p_reason text)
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

-- An explicit full reversal keeps the original amount, evidence and approver intact.
CREATE FUNCTION public.staff_admin_reverse_commission_earning(p_earning_id uuid,p_reason text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=staff_acquisition.require_staff_admin(); e staff_acquisition.commission_earnings; added integer;
BEGIN
  IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 3 AND 500 THEN RAISE EXCEPTION 'Reversal reason required' USING ERRCODE='22023'; END IF;
  SELECT * INTO e FROM staff_acquisition.commission_earnings WHERE id=p_earning_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unknown earning' USING ERRCODE='22023'; END IF;
  IF EXISTS(SELECT FROM staff_acquisition.staff_directory WHERE id=e.staff_id AND auth_user_id=actor) THEN
    RAISE EXCEPTION 'Self-review prohibited' USING ERRCODE='42501';
  END IF;
  INSERT INTO staff_acquisition.commission_reversals(earning_id,reversed_by,reason) VALUES(e.id,actor,btrim(p_reason)) ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS added=ROW_COUNT;
  IF added=1 THEN INSERT INTO staff_acquisition.admin_audit(actor_id,staff_id,action,detail) VALUES(actor,e.staff_id,'commission_earning_reversed',
    jsonb_build_object('earning_id',e.id,'amount_minor',e.amount_minor,'reason',btrim(p_reason))); END IF;
  RETURN added=1;
END;
$$;

-- Current qualification is rechecked whenever the ledger is read; a later refund, test marker,
-- changed provider evidence or invalid partner verification holds an approved earning immediately.
CREATE VIEW staff_acquisition.commission_ledger_rows WITH(security_invoker=true) AS
SELECT s.acquisition_type,s.subject_id,a.staff_id,s.rule_id,s.rule_version,s.threshold,s.rate_bps,s.fixed_minor,s.estimated_minor AS amount_minor,
  s.captured_at,s.evidence_ids,(ra.rule_id IS NOT NULL) AS rule_authorized,e.id AS earning_id,e.approved_at,
  r.reversed_at,
  CASE WHEN r.earning_id IS NOT NULL THEN 'reversed'
    WHEN e.id IS NOT NULL AND (NOT x.current OR e.evidence_snapshot IS DISTINCT FROM staff_acquisition.commission_evidence(s.acquisition_type,s.evidence_ids)) THEN 'hold'
    WHEN e.id IS NOT NULL THEN 'approved'
    WHEN NOT x.current THEN 'evidence_changed'
    ELSE 'pending_review' END AS status
FROM staff_acquisition.commission_review_snapshots s
JOIN staff_acquisition.attributions a USING(acquisition_type,subject_id)
LEFT JOIN staff_acquisition.commission_rule_authorizations ra ON ra.rule_id=s.rule_id
LEFT JOIN staff_acquisition.commission_earnings e USING(acquisition_type,subject_id)
LEFT JOIN staff_acquisition.commission_reversals r ON r.earning_id=e.id
CROSS JOIN LATERAL (SELECT staff_acquisition.commission_snapshot_current(s.acquisition_type,s.subject_id) AS current) x;
REVOKE ALL ON staff_acquisition.commission_ledger_rows FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION staff_acquisition.commission_ledger_summary(p_staff_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT jsonb_build_object('pendingMinor',coalesce(sum(amount_minor) FILTER(WHERE status='pending_review'),0),
   'approvedMinor',coalesce(sum(amount_minor) FILTER(WHERE status='approved'),0),
   'heldMinor',coalesce(sum(amount_minor) FILTER(WHERE status='hold'),0),
   'reversedMinor',coalesce(sum(amount_minor) FILTER(WHERE status='reversed'),0),
   'evidenceChangedMinor',coalesce(sum(amount_minor) FILTER(WHERE status='evidence_changed'),0),
   'payableMinor',0,'paidMinor',0,'total',count(*),'currency','KES')
 FROM staff_acquisition.commission_ledger_rows WHERE staff_id=p_staff_id;
$$;
REVOKE ALL ON FUNCTION staff_acquisition.commission_ledger_summary(uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.staff_admin_commission_ledger(p_staff_id uuid,p_limit integer DEFAULT 25,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM staff_acquisition.require_staff_admin();
  IF NOT EXISTS(SELECT FROM staff_acquisition.staff_directory WHERE id=p_staff_id) THEN RAISE EXCEPTION 'Unknown staff' USING ERRCODE='22023'; END IF;
  RETURN jsonb_build_object('summary',staff_acquisition.commission_ledger_summary(p_staff_id),'entries',
    coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.captured_at DESC,t.acquisition_type,t.subject_id) FROM (
      SELECT l.*,staff_acquisition.commission_evidence(l.acquisition_type,l.evidence_ids) AS evidence,
        e.evidence_snapshot AS approved_evidence,e.reconciliations,e.reason AS approval_reason,r.reason AS reversal_reason
      FROM staff_acquisition.commission_ledger_rows l
      LEFT JOIN staff_acquisition.commission_earnings e ON e.id=l.earning_id
      LEFT JOIN staff_acquisition.commission_reversals r ON r.earning_id=l.earning_id
      WHERE l.staff_id=p_staff_id ORDER BY l.captured_at DESC,l.acquisition_type,l.subject_id
      LIMIT least(greatest(coalesce(p_limit,25),1),25) OFFSET greatest(coalesce(p_offset,0),0)
    ) t),'[]'::jsonb));
END;
$$;
CREATE FUNCTION public.get_my_staff_commission_ledger(p_limit integer DEFAULT 25,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE owner_id uuid;
BEGIN
  IF public.get_my_staff_workspace()->>'status' IS DISTINCT FROM 'ready' THEN RAISE EXCEPTION 'Verified staff session required' USING ERRCODE='42501'; END IF;
  SELECT id INTO owner_id FROM staff_acquisition.staff_directory WHERE auth_user_id=auth.uid() AND status='active';
  IF owner_id IS NULL THEN RAISE EXCEPTION 'Verified staff session required' USING ERRCODE='42501'; END IF;
  RETURN jsonb_build_object('summary',staff_acquisition.commission_ledger_summary(owner_id),'entries',
    coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.captured_at DESC,t.acquisition_type,t.subject_id) FROM (
      SELECT acquisition_type,subject_id,rule_version,amount_minor,captured_at,approved_at,reversed_at,status
      FROM staff_acquisition.commission_ledger_rows WHERE staff_id=owner_id
      ORDER BY captured_at DESC,acquisition_type,subject_id LIMIT least(greatest(coalesce(p_limit,25),1),25) OFFSET greatest(coalesce(p_offset,0),0)
    ) t),'[]'::jsonb));
END;
$$;
REVOKE ALL ON FUNCTION public.staff_admin_authorize_commission_rule(uuid,text),public.staff_admin_approve_commission_earning(text,uuid,jsonb,boolean,text),
  public.staff_admin_reverse_commission_earning(uuid,text),public.staff_admin_commission_ledger(uuid,integer,integer),public.get_my_staff_commission_ledger(integer,integer)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staff_admin_authorize_commission_rule(uuid,text),public.staff_admin_approve_commission_earning(text,uuid,jsonb,boolean,text),
  public.staff_admin_reverse_commission_earning(uuid,text),public.staff_admin_commission_ledger(uuid,integer,integer),public.get_my_staff_commission_ledger(integer,integer) TO authenticated;
