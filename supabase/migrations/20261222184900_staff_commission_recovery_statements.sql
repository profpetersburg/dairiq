-- Staff recoveries and monthly statements: records verified money already received only.
CREATE TABLE staff_acquisition.commission_recovery_receipts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 staff_id uuid NOT NULL REFERENCES staff_acquisition.staff_directory(id) ON DELETE RESTRICT,
 method text NOT NULL CHECK(method IN ('bank','mpesa')),
 reference text NOT NULL UNIQUE CHECK(reference=upper(btrim(reference)) AND length(reference) BETWEEN 3 AND 150),
 received_on date NOT NULL CHECK(isfinite(received_on)),
 amount_minor bigint NOT NULL CHECK(amount_minor>0),
 evidence text NOT NULL CHECK(length(btrim(evidence)) BETWEEN 3 AND 500),
 recorded_at timestamptz NOT NULL DEFAULT now(),recorded_by uuid NOT NULL,UNIQUE(id,staff_id)
);
CREATE INDEX staff_recovery_receipts_staff_date ON staff_acquisition.commission_recovery_receipts(staff_id,received_on,id);
CREATE TABLE staff_acquisition.commission_recovery_allocations (
 receipt_id uuid NOT NULL,earning_id uuid NOT NULL,staff_id uuid NOT NULL,amount_minor bigint NOT NULL CHECK(amount_minor>0),
 PRIMARY KEY(receipt_id,earning_id),
 FOREIGN KEY(receipt_id,staff_id) REFERENCES staff_acquisition.commission_recovery_receipts(id,staff_id) ON DELETE RESTRICT,
 FOREIGN KEY(earning_id,staff_id) REFERENCES staff_acquisition.commission_earnings(id,staff_id) ON DELETE RESTRICT
);
CREATE INDEX staff_recovery_allocations_earning ON staff_acquisition.commission_recovery_allocations(earning_id);
-- A global normalized reference registry prevents cross-direction duplicates atomically.
CREATE TABLE staff_acquisition.commission_external_references (
 reference text PRIMARY KEY CHECK(reference=upper(btrim(reference)) AND length(reference) BETWEEN 3 AND 150),
 kind text NOT NULL CHECK(kind IN ('payout','recovery')),record_id uuid NOT NULL,UNIQUE(kind,record_id)
);
CREATE FUNCTION staff_acquisition.register_commission_reference()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_TABLE_NAME='payout_resolutions' THEN
   IF NEW.status='paid' THEN INSERT INTO staff_acquisition.commission_external_references VALUES(upper(btrim(NEW.reference)),'payout',NEW.attempt_id); END IF;
 ELSIF TG_TABLE_NAME='commission_recovery_receipts' THEN
   INSERT INTO staff_acquisition.commission_external_references VALUES(NEW.reference,'recovery',NEW.id);
 ELSE RAISE EXCEPTION 'Unexpected reference writer'; END IF;
 RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION staff_acquisition.register_commission_reference() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER staff_payout_register_reference AFTER INSERT ON staff_acquisition.payout_resolutions FOR EACH ROW EXECUTE FUNCTION staff_acquisition.register_commission_reference();
-- Install the outgoing trigger before backfill. CREATE TRIGGER takes a table lock;
-- pre-installation writes are included in backfill and subsequent writes register
-- through the trigger. Duplicate existing payout references refer to the same attempt
-- (the original paid-reference unique index). Recovery writers are not exposed yet.
INSERT INTO staff_acquisition.commission_external_references(reference,kind,record_id)
 SELECT upper(btrim(reference)),'payout',attempt_id FROM staff_acquisition.payout_resolutions WHERE status='paid'
 ON CONFLICT DO NOTHING;
CREATE TRIGGER staff_recovery_register_reference AFTER INSERT ON staff_acquisition.commission_recovery_receipts FOR EACH ROW EXECUTE FUNCTION staff_acquisition.register_commission_reference();
ALTER TABLE staff_acquisition.commission_recovery_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_acquisition.commission_recovery_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_acquisition.commission_external_references ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON staff_acquisition.commission_recovery_receipts,staff_acquisition.commission_recovery_allocations,staff_acquisition.commission_external_references FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE staff_acquisition.admin_audit DROP CONSTRAINT admin_audit_action_check;
ALTER TABLE staff_acquisition.admin_audit ADD CONSTRAINT admin_audit_action_check CHECK(action IN (
 'provision','deactivate','identity_removed','cutoff_changed','invite','activate','invitation_revealed','invitation_replaced',
 'commission_rule_created','commission_rule_authorized','commission_earning_approved','commission_earning_reversed',
 'commission_payout_reserved','commission_payout_paid','commission_payout_failed','commission_recovery_received'));
CREATE VIEW staff_acquisition.commission_recovery_totals WITH(security_invoker=true) AS
 SELECT earning_id,sum(amount_minor)::bigint AS recovered_minor FROM staff_acquisition.commission_recovery_allocations GROUP BY earning_id;
REVOKE ALL ON staff_acquisition.commission_recovery_totals FROM PUBLIC,anon,authenticated,service_role;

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
  CASE WHEN r.earning_id IS NOT NULL THEN greatest(coalesce(p.paid_minor,0)-coalesce(c.recovered_minor,0),0) ELSE 0 END::bigint AS recovery_minor,
  CASE WHEN e.id IS NOT NULL AND r.earning_id IS NULL AND (NOT x.current OR e.evidence_snapshot IS DISTINCT FROM staff_acquisition.commission_evidence(s.acquisition_type,s.evidence_ids))
    THEN coalesce(p.paid_minor,0) ELSE 0 END::bigint AS paid_review_minor,
  coalesce(c.recovered_minor,0)::bigint AS recovered_minor
FROM staff_acquisition.commission_review_snapshots s
JOIN staff_acquisition.attributions a USING(acquisition_type,subject_id)
LEFT JOIN staff_acquisition.commission_rule_authorizations ra ON ra.rule_id=s.rule_id
LEFT JOIN staff_acquisition.commission_earnings e USING(acquisition_type,subject_id)
LEFT JOIN staff_acquisition.commission_reversals r ON r.earning_id=e.id
LEFT JOIN staff_acquisition.payout_allocation_totals p ON p.earning_id=e.id
LEFT JOIN staff_acquisition.commission_recovery_totals c ON c.earning_id=e.id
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
   'reservedMinor',coalesce(sum(reserved_minor),0),'recoveryMinor',coalesce(sum(recovery_minor),0),'recoveredMinor',coalesce(sum(recovered_minor),0),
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
      SELECT acquisition_type,subject_id,rule_version,amount_minor,captured_at,approved_at,reversed_at,status,paid_minor,reserved_minor,payable_minor,recovery_minor,paid_review_minor,recovered_minor,earning_id
      FROM staff_acquisition.commission_ledger_rows WHERE staff_id=owner_id
      ORDER BY captured_at DESC,acquisition_type,subject_id LIMIT least(greatest(coalesce(p_limit,25),1),25) OFFSET greatest(coalesce(p_offset,0),0)
    ) t),'[]'::jsonb));
END;
$$;



-- Exact replay by normalized receipt reference; lock staff then earnings as for payouts.
CREATE FUNCTION public.staff_admin_record_commission_recovery(p_staff_id uuid,p_method text,p_reference text,p_received_on date,p_allocations jsonb,p_evidence text,p_attested boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=staff_acquisition.require_staff_admin(); owner_id uuid; ref text:=nullif(upper(btrim(p_reference)),'');
 prev staff_acquisition.commission_recovery_receipts; saved jsonb; picked record; receipt uuid; total bigint:=0; paid_as_of bigint; recovered bigint;
BEGIN
 SELECT auth_user_id INTO owner_id FROM staff_acquisition.staff_directory WHERE id=p_staff_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unknown staff' USING ERRCODE='22023'; END IF;
 IF owner_id=actor THEN RAISE EXCEPTION 'Self-recovery prohibited' USING ERRCODE='42501'; END IF;
 IF p_attested IS DISTINCT FROM true OR p_method IS NULL OR p_method NOT IN ('bank','mpesa') OR ref IS NULL OR length(ref) NOT BETWEEN 3 AND 150
   OR p_received_on IS NULL OR NOT isfinite(p_received_on) OR p_received_on>(now() AT TIME ZONE 'Africa/Nairobi')::date
   OR p_evidence IS NULL OR length(btrim(p_evidence)) NOT BETWEEN 3 AND 500 OR p_allocations IS NULL OR jsonb_typeof(p_allocations)<>'object'
 THEN RAISE EXCEPTION 'Verified receipt details required' USING ERRCODE='22023'; END IF;
 IF (SELECT count(*) FROM jsonb_each(p_allocations)) NOT BETWEEN 1 AND 25 OR EXISTS(
    SELECT FROM jsonb_each(p_allocations) a WHERE a.key !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      OR jsonb_typeof(a.value)<>'number' OR a.value::text !~ '^[1-9][0-9]{0,11}$')
 THEN RAISE EXCEPTION 'Select 1–25 exact positive minor-unit allocations' USING ERRCODE='22023'; END IF;
 SELECT * INTO prev FROM staff_acquisition.commission_recovery_receipts WHERE reference=ref;
 IF FOUND THEN
   IF prev.staff_id IS DISTINCT FROM p_staff_id THEN RAISE EXCEPTION 'Reference already recorded' USING ERRCODE='23505'; END IF;
   SELECT coalesce(jsonb_object_agg(earning_id::text,amount_minor),'{}'::jsonb) INTO saved FROM staff_acquisition.commission_recovery_allocations WHERE receipt_id=prev.id;
   IF prev.method<>p_method OR prev.received_on<>p_received_on OR prev.evidence<>btrim(p_evidence) OR saved IS DISTINCT FROM p_allocations
   THEN RAISE EXCEPTION 'Reference already recorded with different details' USING ERRCODE='23505'; END IF;
   RETURN prev.id;
 END IF;
 FOR picked IN SELECT key::uuid AS id,value::text::bigint AS amount FROM jsonb_each(p_allocations) ORDER BY key LOOP
   PERFORM id FROM staff_acquisition.commission_earnings WHERE id=picked.id AND staff_id=p_staff_id FOR UPDATE;
   IF NOT FOUND OR NOT EXISTS(SELECT FROM staff_acquisition.commission_reversals WHERE earning_id=picked.id)
   THEN RAISE EXCEPTION 'Only reversed earnings for this staff member may be recovered' USING ERRCODE='22023'; END IF;
   SELECT coalesce(sum(a.amount_minor),0) INTO paid_as_of FROM staff_acquisition.payout_allocations a JOIN staff_acquisition.payout_resolutions r ON r.attempt_id=a.attempt_id
     WHERE a.earning_id=picked.id AND r.status='paid' AND r.paid_on<=p_received_on;
   SELECT coalesce(sum(amount_minor),0) INTO recovered FROM staff_acquisition.commission_recovery_allocations WHERE earning_id=picked.id;
   IF picked.amount>paid_as_of-recovered THEN RAISE EXCEPTION 'Recovery exceeds confirmed unrecovered payment' USING ERRCODE='22023'; END IF;
   total:=total+picked.amount;
 END LOOP;
 INSERT INTO staff_acquisition.commission_recovery_receipts(staff_id,method,reference,received_on,amount_minor,evidence,recorded_by)
  VALUES(p_staff_id,p_method,ref,p_received_on,total,btrim(p_evidence),actor) RETURNING id INTO receipt;
 INSERT INTO staff_acquisition.commission_recovery_allocations(receipt_id,earning_id,staff_id,amount_minor)
  SELECT receipt,key::uuid,p_staff_id,value::text::bigint FROM jsonb_each(p_allocations);
 INSERT INTO staff_acquisition.admin_audit(actor_id,staff_id,action,detail) VALUES(actor,p_staff_id,'commission_recovery_received',
  jsonb_build_object('receipt_id',receipt,'amount_minor',total,'reference',ref,'received_on',p_received_on,'method',p_method,'evidence',btrim(p_evidence)));
 RETURN receipt;
END;
$$;
REVOKE ALL ON FUNCTION public.staff_admin_record_commission_recovery(uuid,text,text,date,jsonb,text,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staff_admin_record_commission_recovery(uuid,text,text,date,jsonb,text,boolean) TO authenticated;

-- Activity uses Nairobi approval/reversal dates and actual external payment/receipt dates;
-- recorded timestamps preserve visibility into backdated reconciliation. Balance is not payable.
CREATE VIEW staff_acquisition.commission_statement_events WITH(security_invoker=true) AS
 SELECT e.staff_id,e.id AS earning_id,e.id AS transaction_id,e.acquisition_type,(e.approved_at AT TIME ZONE 'Africa/Nairobi')::date AS effective_date,
   e.approved_at AS recorded_at,'earned'::text AS kind,e.amount_minor,e.amount_minor AS delta_minor,NULL::text AS method,NULL::text AS reference,NULL::date AS batch_period
 FROM staff_acquisition.commission_earnings e
 UNION ALL
 SELECT e.staff_id,e.id,e.id,e.acquisition_type,(r.reversed_at AT TIME ZONE 'Africa/Nairobi')::date,r.reversed_at,'reversed',e.amount_minor,-e.amount_minor,NULL,NULL,NULL
 FROM staff_acquisition.commission_reversals r JOIN staff_acquisition.commission_earnings e ON e.id=r.earning_id
 UNION ALL
 SELECT x.staff_id,x.earning_id,a.id,e.acquisition_type,r.paid_on,r.resolved_at,'paid',x.amount_minor,-x.amount_minor,a.method,r.reference,b.period
 FROM staff_acquisition.payout_allocations x JOIN staff_acquisition.payout_attempts a ON a.id=x.attempt_id JOIN staff_acquisition.payout_batches b ON b.id=a.batch_id
 JOIN staff_acquisition.payout_resolutions r ON r.attempt_id=a.id AND r.status='paid' JOIN staff_acquisition.commission_earnings e ON e.id=x.earning_id
 UNION ALL
 SELECT x.staff_id,x.earning_id,r.id,e.acquisition_type,r.received_on,r.recorded_at,'recovered',x.amount_minor,x.amount_minor,r.method,r.reference,NULL
 FROM staff_acquisition.commission_recovery_allocations x JOIN staff_acquisition.commission_recovery_receipts r ON r.id=x.receipt_id
 JOIN staff_acquisition.commission_earnings e ON e.id=x.earning_id;
REVOKE ALL ON staff_acquisition.commission_statement_events FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION staff_acquisition.commission_monthly_statement(p_staff_id uuid,p_period date)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE result jsonb; period_end date;
BEGIN
 IF p_period IS NULL OR NOT isfinite(p_period) OR extract(day FROM p_period)<>1 OR p_period>date_trunc('month',now() AT TIME ZONE 'Africa/Nairobi')::date
 THEN RAISE EXCEPTION 'Choose a current or past Nairobi calendar month' USING ERRCODE='22023'; END IF;
 period_end:=(p_period+interval '1 month')::date;
 IF (SELECT count(*) FROM (SELECT 1 FROM staff_acquisition.commission_statement_events WHERE staff_id=p_staff_id AND effective_date>=p_period AND effective_date<period_end LIMIT 5001) n)>5000
 THEN RAISE EXCEPTION 'Statement exceeds 5000 events; request administrative export' USING ERRCODE='54000'; END IF;
 WITH events AS MATERIALIZED (SELECT * FROM staff_acquisition.commission_statement_events WHERE staff_id=p_staff_id AND effective_date<period_end),
 totals AS (
 SELECT coalesce(sum(delta_minor) FILTER(WHERE effective_date<p_period),0) AS opening,
   coalesce(sum(amount_minor) FILTER(WHERE effective_date>=p_period AND kind='earned'),0) AS earned,
   coalesce(sum(amount_minor) FILTER(WHERE effective_date>=p_period AND kind='reversed'),0) AS reversed,
   coalesce(sum(amount_minor) FILTER(WHERE effective_date>=p_period AND kind='paid'),0) AS paid,
   coalesce(sum(amount_minor) FILTER(WHERE effective_date>=p_period AND kind='recovered'),0) AS recovered,
   coalesce(sum(delta_minor),0) AS closing FROM events
 )
 SELECT jsonb_build_object('period',p_period,'currency','KES','generatedAt',now(),'staffCode',d.staff_code,'staffName',d.display_name,
  'openingMinor',t.opening::text,'earnedMinor',t.earned::text,'reversedMinor',t.reversed::text,'paidMinor',t.paid::text,
  'recoveredMinor',t.recovered::text,'closingMinor',t.closing::text,
  'entries',coalesce((SELECT jsonb_agg(jsonb_build_object('date',effective_date,'recordedAt',recorded_at,'kind',kind,'earningId',earning_id,'transactionId',transaction_id,
    'acquisitionType',acquisition_type,'amountMinor',amount_minor::text,'deltaMinor',delta_minor::text,'method',method,'reference',reference,'batchPeriod',batch_period)
    ORDER BY effective_date,recorded_at,kind,transaction_id,earning_id) FROM events WHERE effective_date>=p_period),'[]'::jsonb)) INTO result
 FROM totals t CROSS JOIN staff_acquisition.staff_directory d WHERE d.id=p_staff_id;
 IF result IS NULL THEN RAISE EXCEPTION 'Unknown staff' USING ERRCODE='22023'; END IF;
 RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION staff_acquisition.commission_monthly_statement(uuid,date) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.staff_admin_commission_statement(p_staff_id uuid,p_period date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM staff_acquisition.require_staff_admin();
 RETURN staff_acquisition.commission_monthly_statement(p_staff_id,p_period);
END;
$$;
CREATE FUNCTION public.get_my_staff_commission_statement(p_period date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE owner_id uuid;
BEGIN
 IF public.get_my_staff_workspace()->>'status' IS DISTINCT FROM 'ready' THEN RAISE EXCEPTION 'Verified staff session required' USING ERRCODE='42501'; END IF;
 SELECT id INTO owner_id FROM staff_acquisition.staff_directory WHERE auth_user_id=auth.uid() AND status='active';
 IF owner_id IS NULL THEN RAISE EXCEPTION 'Verified staff session required' USING ERRCODE='42501'; END IF;
 RETURN staff_acquisition.commission_monthly_statement(owner_id,p_period);
END;
$$;
REVOKE ALL ON FUNCTION public.staff_admin_commission_statement(uuid,date),public.get_my_staff_commission_statement(date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staff_admin_commission_statement(uuid,date),public.get_my_staff_commission_statement(date) TO authenticated;
