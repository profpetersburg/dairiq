-- Issue #216: monthly staff commission payout reservations and manual reconciliation.
-- No external transfer initiation; every operation is an audited internal record.
CREATE TABLE staff_acquisition.payout_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id uuid NOT NULL REFERENCES staff_acquisition.staff_directory(id) ON DELETE RESTRICT,
  period date NOT NULL CHECK (extract(day FROM period)=1),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  UNIQUE(staff_id,period), UNIQUE(id,staff_id)
);
CREATE TABLE staff_acquisition.payout_attempts (
  id uuid PRIMARY KEY,
  batch_id uuid NOT NULL,
  staff_id uuid NOT NULL,
  method text NOT NULL CHECK(method IN ('mpesa','bank')),
  amount_minor bigint NOT NULL CHECK(amount_minor>0),
  reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 3 AND 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  FOREIGN KEY(batch_id,staff_id) REFERENCES staff_acquisition.payout_batches(id,staff_id) ON DELETE RESTRICT,
  UNIQUE(id,staff_id)
);
CREATE INDEX staff_payout_attempts_staff ON staff_acquisition.payout_attempts(staff_id,created_at DESC,id);
ALTER TABLE staff_acquisition.commission_earnings ADD CONSTRAINT commission_earning_staff_unique UNIQUE(id,staff_id);
CREATE TABLE staff_acquisition.payout_allocations (
  attempt_id uuid NOT NULL,
  earning_id uuid NOT NULL,
  staff_id uuid NOT NULL,
  amount_minor bigint NOT NULL CHECK(amount_minor>0),
  PRIMARY KEY(attempt_id,earning_id),
  FOREIGN KEY(attempt_id,staff_id) REFERENCES staff_acquisition.payout_attempts(id,staff_id) ON DELETE RESTRICT,
  FOREIGN KEY(earning_id,staff_id) REFERENCES staff_acquisition.commission_earnings(id,staff_id) ON DELETE RESTRICT
);
CREATE INDEX staff_payout_allocations_earning ON staff_acquisition.payout_allocations(earning_id);
CREATE TABLE staff_acquisition.payout_resolutions (
  attempt_id uuid PRIMARY KEY REFERENCES staff_acquisition.payout_attempts(id) ON DELETE RESTRICT,
  status text NOT NULL CHECK(status IN ('paid','failed')),
  reference text CHECK(reference IS NULL OR length(btrim(reference)) BETWEEN 3 AND 150),
  paid_on date,
  evidence text NOT NULL CHECK(length(btrim(evidence)) BETWEEN 3 AND 500),
  resolved_at timestamptz NOT NULL DEFAULT now(),
  resolved_by uuid NOT NULL,
  CHECK((status='paid' AND reference IS NOT NULL AND paid_on IS NOT NULL) OR
        (status='failed' AND reference IS NULL AND paid_on IS NULL))
);
CREATE UNIQUE INDEX staff_payout_unique_external_reference ON staff_acquisition.payout_resolutions(upper(btrim(reference))) WHERE status='paid';
ALTER TABLE staff_acquisition.payout_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_acquisition.payout_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_acquisition.payout_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_acquisition.payout_resolutions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON staff_acquisition.payout_batches,staff_acquisition.payout_attempts,staff_acquisition.payout_allocations,staff_acquisition.payout_resolutions FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE staff_acquisition.admin_audit DROP CONSTRAINT admin_audit_action_check;
ALTER TABLE staff_acquisition.admin_audit ADD CONSTRAINT admin_audit_action_check CHECK(action IN (
  'provision','deactivate','identity_removed','cutoff_changed','invite','activate','invitation_revealed','invitation_replaced',
  'commission_rule_created','commission_rule_authorized','commission_earning_approved','commission_earning_reversed',
  'commission_payout_reserved','commission_payout_paid','commission_payout_failed'));

CREATE VIEW staff_acquisition.payout_allocation_totals WITH(security_invoker=true) AS
SELECT a.earning_id,
  coalesce(sum(a.amount_minor) FILTER(WHERE r.status='paid'),0)::bigint AS paid_minor,
  coalesce(sum(a.amount_minor) FILTER(WHERE r.attempt_id IS NULL),0)::bigint AS reserved_minor
FROM staff_acquisition.payout_allocations a LEFT JOIN staff_acquisition.payout_resolutions r ON r.attempt_id=a.attempt_id
GROUP BY a.earning_id;
REVOKE ALL ON staff_acquisition.payout_allocation_totals FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE VIEW staff_acquisition.commission_ledger_rows WITH(security_invoker=true) AS
SELECT s.acquisition_type,s.subject_id,a.staff_id,s.rule_id,s.rule_version,s.threshold,s.rate_bps,s.fixed_minor,s.estimated_minor AS amount_minor,
  s.captured_at,s.evidence_ids,(ra.rule_id IS NOT NULL) AS rule_authorized,e.id AS earning_id,e.approved_at,
  r.reversed_at,
  CASE WHEN r.earning_id IS NOT NULL THEN 'reversed'
    WHEN e.id IS NOT NULL AND (NOT x.current OR e.evidence_snapshot IS DISTINCT FROM staff_acquisition.commission_evidence(s.acquisition_type,s.evidence_ids)) THEN 'hold'
    WHEN e.id IS NOT NULL THEN 'approved'
    WHEN NOT x.current THEN 'evidence_changed'
    ELSE 'pending_review' END AS status,
  coalesce(p.paid_minor,0)::bigint AS paid_minor,coalesce(p.reserved_minor,0)::bigint AS reserved_minor,
  CASE WHEN e.id IS NOT NULL AND r.earning_id IS NULL AND x.current
    AND e.evidence_snapshot IS NOT DISTINCT FROM staff_acquisition.commission_evidence(s.acquisition_type,s.evidence_ids)
    THEN greatest(e.amount_minor-coalesce(p.paid_minor,0)-coalesce(p.reserved_minor,0),0) ELSE 0 END::bigint AS payable_minor,
  CASE WHEN r.earning_id IS NOT NULL THEN coalesce(p.paid_minor,0) ELSE 0 END::bigint AS recovery_minor,
  CASE WHEN e.id IS NOT NULL AND r.earning_id IS NULL AND (NOT x.current OR e.evidence_snapshot IS DISTINCT FROM staff_acquisition.commission_evidence(s.acquisition_type,s.evidence_ids))
    THEN coalesce(p.paid_minor,0) ELSE 0 END::bigint AS paid_review_minor
FROM staff_acquisition.commission_review_snapshots s
JOIN staff_acquisition.attributions a USING(acquisition_type,subject_id)
LEFT JOIN staff_acquisition.commission_rule_authorizations ra ON ra.rule_id=s.rule_id
LEFT JOIN staff_acquisition.commission_earnings e USING(acquisition_type,subject_id)
LEFT JOIN staff_acquisition.commission_reversals r ON r.earning_id=e.id
LEFT JOIN staff_acquisition.payout_allocation_totals p ON p.earning_id=e.id
CROSS JOIN LATERAL (SELECT staff_acquisition.commission_snapshot_current(s.acquisition_type,s.subject_id) AS current) x;
REVOKE ALL ON staff_acquisition.commission_ledger_rows FROM PUBLIC,anon,authenticated,service_role;


CREATE OR REPLACE FUNCTION staff_acquisition.commission_ledger_summary(p_staff_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT jsonb_build_object('pendingMinor',coalesce(sum(amount_minor) FILTER(WHERE status='pending_review'),0),
   'approvedMinor',coalesce(sum(amount_minor) FILTER(WHERE status='approved'),0),
   'heldMinor',coalesce(sum(amount_minor) FILTER(WHERE status='hold'),0),
   'reversedMinor',coalesce(sum(amount_minor) FILTER(WHERE status='reversed'),0),
   'evidenceChangedMinor',coalesce(sum(amount_minor) FILTER(WHERE status='evidence_changed'),0),
   'payableMinor',coalesce(sum(payable_minor),0),'paidMinor',coalesce(sum(paid_minor),0),
   'reservedMinor',coalesce(sum(reserved_minor),0),'recoveryMinor',coalesce(sum(recovery_minor),0),
   'paidReviewMinor',coalesce(sum(paid_review_minor),0),'total',count(*),'currency','KES')
 FROM staff_acquisition.commission_ledger_rows WHERE staff_id=p_staff_id;
$$;
REVOKE ALL ON FUNCTION staff_acquisition.commission_ledger_summary(uuid) FROM PUBLIC,anon,authenticated,service_role;


CREATE OR REPLACE FUNCTION public.get_my_staff_commission_ledger(p_limit integer DEFAULT 25,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE owner_id uuid;
BEGIN
  IF public.get_my_staff_workspace()->>'status' IS DISTINCT FROM 'ready' THEN RAISE EXCEPTION 'Verified staff session required' USING ERRCODE='42501'; END IF;
  SELECT id INTO owner_id FROM staff_acquisition.staff_directory WHERE auth_user_id=auth.uid() AND status='active';
  IF owner_id IS NULL THEN RAISE EXCEPTION 'Verified staff session required' USING ERRCODE='42501'; END IF;
  RETURN jsonb_build_object('summary',staff_acquisition.commission_ledger_summary(owner_id),'entries',
    coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.captured_at DESC,t.acquisition_type,t.subject_id) FROM (
      SELECT acquisition_type,subject_id,rule_version,amount_minor,captured_at,approved_at,reversed_at,status,paid_minor,reserved_minor,payable_minor,recovery_minor,paid_review_minor,earning_id
      FROM staff_acquisition.commission_ledger_rows WHERE staff_id=owner_id
      ORDER BY captured_at DESC,acquisition_type,subject_id LIMIT least(greatest(coalesce(p_limit,25),1),25) OFFSET greatest(coalesce(p_offset,0),0)
    ) t),'[]'::jsonb));
END;
$$;


-- Reserve exact, positive minor-unit allocations. A staff directory row lock serializes
-- reservation and resolution for that recipient; earning row locks serialize with explicit reversals.
-- One unresolved payment per recipient. Unknown/timeouts stay reserved, never silently release funds.
CREATE FUNCTION public.staff_admin_reserve_commission_payout(p_staff_id uuid,p_period date,p_method text,p_allocations jsonb,p_request_id uuid,p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=staff_acquisition.require_staff_admin(); owner_id uuid; batch uuid; prev staff_acquisition.payout_attempts;
  picked record; earning staff_acquisition.commission_earnings; avail bigint; total bigint:=0; saved jsonb;
BEGIN
  SELECT auth_user_id INTO owner_id FROM staff_acquisition.staff_directory WHERE id=p_staff_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unknown staff' USING ERRCODE='22023'; END IF;
  IF owner_id=actor THEN RAISE EXCEPTION 'Self-payment prohibited' USING ERRCODE='42501'; END IF;
  IF p_request_id IS NULL OR p_method IS NULL OR p_method NOT IN ('bank','mpesa') OR
    p_period IS NULL OR extract(day FROM p_period)<>1 OR p_period>date_trunc('month',now() AT TIME ZONE 'Africa/Nairobi')::date OR
    p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 3 AND 500 OR
    p_allocations IS NULL OR jsonb_typeof(p_allocations)<>'object'
  THEN RAISE EXCEPTION 'Invalid payout details' USING ERRCODE='22023'; END IF;
  IF (SELECT count(*) FROM jsonb_each(p_allocations)) NOT BETWEEN 1 AND 25 OR EXISTS(
    SELECT FROM jsonb_each(p_allocations) a WHERE a.key !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      OR jsonb_typeof(a.value)<>'number' OR a.value::text !~ '^[1-9][0-9]{0,11}$')
  THEN RAISE EXCEPTION 'Select 1–25 exact positive minor-unit allocations' USING ERRCODE='22023'; END IF;
  SELECT * INTO prev FROM staff_acquisition.payout_attempts WHERE id=p_request_id;
  IF FOUND THEN
    SELECT coalesce(jsonb_object_agg(earning_id::text,amount_minor),'{}'::jsonb) INTO saved FROM staff_acquisition.payout_allocations WHERE attempt_id=prev.id;
    IF prev.staff_id IS DISTINCT FROM p_staff_id OR prev.method<>p_method OR prev.reason<>btrim(p_reason) OR saved IS DISTINCT FROM p_allocations
      OR NOT EXISTS(SELECT FROM staff_acquisition.payout_batches WHERE id=prev.batch_id AND period=p_period)
    THEN RAISE EXCEPTION 'Request already exists with different details' USING ERRCODE='22023'; END IF;
    RETURN prev.id;
  END IF;
  IF EXISTS(SELECT FROM staff_acquisition.payout_attempts a LEFT JOIN staff_acquisition.payout_resolutions r ON r.attempt_id=a.id WHERE a.staff_id=p_staff_id AND r.attempt_id IS NULL)
  THEN RAISE EXCEPTION 'Resolve the existing payment attempt first' USING ERRCODE='22023'; END IF;
  FOR picked IN SELECT key::uuid AS id,value::text::bigint AS amount FROM jsonb_each(p_allocations) ORDER BY key LOOP
    SELECT * INTO earning FROM staff_acquisition.commission_earnings WHERE id=picked.id AND staff_id=p_staff_id FOR UPDATE;
    IF NOT FOUND OR (earning.approved_at AT TIME ZONE 'Africa/Nairobi')::date >= (p_period+interval '1 month')::date
    THEN RAISE EXCEPTION 'Earning not eligible for this recipient and month' USING ERRCODE='22023'; END IF;
    SELECT payable_minor INTO avail FROM staff_acquisition.commission_ledger_rows WHERE earning_id=picked.id AND staff_id=p_staff_id;
    IF avail IS NULL OR picked.amount>avail THEN RAISE EXCEPTION 'Allocation exceeds current eligible balance' USING ERRCODE='22023'; END IF;
    total:=total+picked.amount;
  END LOOP;
  -- Any previously paid invalidated commission requires separate investigation before further payouts.
  IF EXISTS(SELECT FROM staff_acquisition.commission_ledger_rows WHERE staff_id=p_staff_id AND (recovery_minor>0 OR paid_review_minor>0))
  THEN RAISE EXCEPTION 'Previously paid commission requires recovery or evidence review' USING ERRCODE='22023'; END IF;
  INSERT INTO staff_acquisition.payout_batches(staff_id,period,created_by) VALUES(p_staff_id,p_period,actor) ON CONFLICT(staff_id,period) DO NOTHING;
  SELECT id INTO batch FROM staff_acquisition.payout_batches WHERE staff_id=p_staff_id AND period=p_period;
  INSERT INTO staff_acquisition.payout_attempts(id,batch_id,staff_id,method,amount_minor,reason,created_by)
    VALUES(p_request_id,batch,p_staff_id,p_method,total,btrim(p_reason),actor);
  INSERT INTO staff_acquisition.payout_allocations(attempt_id,earning_id,staff_id,amount_minor)
    SELECT p_request_id,key::uuid,p_staff_id,value::text::bigint FROM jsonb_each(p_allocations);
  INSERT INTO staff_acquisition.admin_audit(actor_id,staff_id,action,detail) VALUES(actor,p_staff_id,'commission_payout_reserved',
    jsonb_build_object('attempt_id',p_request_id,'batch_id',batch,'amount_minor',total,'period',p_period,'reason',btrim(p_reason)));
  RETURN p_request_id;
END;
$$;

-- Only record independently confirmed external outcomes. A failed/unknown API call is NOT proof of failure.
-- Even if an earning becomes held/reversed while a transfer is in flight, confirmed money movement must
-- be recorded truthfully; the ledger then exposes paid-review/recovery amounts, not new payable balance.
CREATE FUNCTION public.staff_admin_resolve_commission_payout(p_attempt_id uuid,p_status text,p_reference text,p_paid_on date,p_evidence text,p_attested boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=staff_acquisition.require_staff_admin(); a staff_acquisition.payout_attempts;
  r staff_acquisition.payout_resolutions; owner_id uuid; ref text:=nullif(upper(btrim(p_reference)),'');
BEGIN
  SELECT * INTO a FROM staff_acquisition.payout_attempts WHERE id=p_attempt_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unknown payout attempt' USING ERRCODE='22023'; END IF;
  SELECT auth_user_id INTO owner_id FROM staff_acquisition.staff_directory WHERE id=a.staff_id FOR UPDATE;
  IF owner_id=actor THEN RAISE EXCEPTION 'Self-payment prohibited' USING ERRCODE='42501'; END IF;
  IF p_attested IS DISTINCT FROM true OR p_evidence IS NULL OR length(btrim(p_evidence)) NOT BETWEEN 3 AND 500 OR
    p_status IS NULL OR p_status NOT IN ('paid','failed') OR
    (p_status='paid' AND (ref IS NULL OR length(ref) NOT BETWEEN 3 AND 150 OR p_paid_on IS NULL OR
      p_paid_on<(a.created_at AT TIME ZONE 'Africa/Nairobi')::date OR p_paid_on>(now() AT TIME ZONE 'Africa/Nairobi')::date)) OR
    (p_status='failed' AND (ref IS NOT NULL OR p_paid_on IS NOT NULL))
  THEN RAISE EXCEPTION 'Confirmed external outcome and evidence required' USING ERRCODE='22023'; END IF;
  SELECT * INTO r FROM staff_acquisition.payout_resolutions WHERE attempt_id=a.id;
  IF FOUND THEN
    IF r.status<>p_status OR r.reference IS DISTINCT FROM ref OR r.paid_on IS DISTINCT FROM p_paid_on OR r.evidence<>btrim(p_evidence)
    THEN RAISE EXCEPTION 'Payout already resolved; original record retained' USING ERRCODE='22023'; END IF;
    RETURN false;
  END IF;
  PERFORM e.id FROM staff_acquisition.commission_earnings e JOIN staff_acquisition.payout_allocations x ON x.earning_id=e.id
    WHERE x.attempt_id=a.id ORDER BY e.id FOR UPDATE OF e;
  INSERT INTO staff_acquisition.payout_resolutions(attempt_id,status,reference,paid_on,evidence,resolved_by)
    VALUES(a.id,p_status,ref,p_paid_on,btrim(p_evidence),actor);
  INSERT INTO staff_acquisition.admin_audit(actor_id,staff_id,action,detail) VALUES(actor,a.staff_id,'commission_payout_'||p_status,
    jsonb_build_object('attempt_id',a.id,'amount_minor',a.amount_minor,'reference',ref,'paid_on',p_paid_on,'evidence',btrim(p_evidence)));
  RETURN true;
END;
$$;

CREATE FUNCTION staff_acquisition.payout_history(p_staff_id uuid,p_admin boolean,p_limit integer,p_offset integer)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT jsonb_build_object('total',(SELECT count(*) FROM staff_acquisition.payout_attempts WHERE staff_id=p_staff_id),
   'entries',coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.created_at DESC,t.id) FROM (
    SELECT a.id,b.period,a.amount_minor,a.method,a.created_at,coalesce(r.status,'processing') AS status,r.reference,r.paid_on,r.resolved_at,
      CASE WHEN p_admin THEN r.evidence END AS resolution_evidence,CASE WHEN p_admin THEN a.reason END AS reservation_reason,
      CASE WHEN r.attempt_id IS NULL THEN NOT EXISTS(SELECT FROM staff_acquisition.commission_ledger_rows l
        WHERE l.staff_id=a.staff_id AND (l.recovery_minor>0 OR l.paid_review_minor>0)) AND NOT EXISTS(
        SELECT FROM staff_acquisition.payout_allocations x JOIN staff_acquisition.commission_ledger_rows l ON l.earning_id=x.earning_id
        WHERE x.attempt_id=a.id AND l.status<>'approved') ELSE false END AS eligible_now,
      (SELECT jsonb_agg(jsonb_build_object('earning_id',x.earning_id,'acquisition_type',e.acquisition_type,'amount_minor',x.amount_minor) ORDER BY x.earning_id)
        FROM staff_acquisition.payout_allocations x JOIN staff_acquisition.commission_earnings e ON e.id=x.earning_id WHERE x.attempt_id=a.id) AS allocations
    FROM staff_acquisition.payout_attempts a JOIN staff_acquisition.payout_batches b ON b.id=a.batch_id
    LEFT JOIN staff_acquisition.payout_resolutions r ON r.attempt_id=a.id WHERE a.staff_id=p_staff_id
    ORDER BY a.created_at DESC,a.id LIMIT least(greatest(coalesce(p_limit,25),1),25) OFFSET greatest(coalesce(p_offset,0),0)
   ) t),'[]'::jsonb));
$$;
REVOKE ALL ON FUNCTION staff_acquisition.payout_history(uuid,boolean,integer,integer) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.staff_admin_commission_payouts(p_staff_id uuid,p_limit integer DEFAULT 25,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM staff_acquisition.require_staff_admin();
  IF NOT EXISTS(SELECT FROM staff_acquisition.staff_directory WHERE id=p_staff_id) THEN RAISE EXCEPTION 'Unknown staff' USING ERRCODE='22023'; END IF;
  RETURN staff_acquisition.payout_history(p_staff_id,true,p_limit,p_offset);
END;
$$;
CREATE FUNCTION public.get_my_staff_commission_payouts(p_limit integer DEFAULT 25,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE owner_id uuid;
BEGIN
  IF public.get_my_staff_workspace()->>'status' IS DISTINCT FROM 'ready' THEN RAISE EXCEPTION 'Verified staff session required' USING ERRCODE='42501'; END IF;
  SELECT id INTO owner_id FROM staff_acquisition.staff_directory WHERE auth_user_id=auth.uid() AND status='active';
  IF owner_id IS NULL THEN RAISE EXCEPTION 'Verified staff session required' USING ERRCODE='42501'; END IF;
  RETURN staff_acquisition.payout_history(owner_id,false,p_limit,p_offset);
END;
$$;
REVOKE ALL ON FUNCTION public.staff_admin_reserve_commission_payout(uuid,date,text,jsonb,uuid,text),public.staff_admin_resolve_commission_payout(uuid,text,text,date,text,boolean),
  public.staff_admin_commission_payouts(uuid,integer,integer),public.get_my_staff_commission_payouts(integer,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staff_admin_reserve_commission_payout(uuid,date,text,jsonb,uuid,text),public.staff_admin_resolve_commission_payout(uuid,text,text,date,text,boolean),
  public.staff_admin_commission_payouts(uuid,integer,integer),public.get_my_staff_commission_payouts(integer,integer) TO authenticated;
