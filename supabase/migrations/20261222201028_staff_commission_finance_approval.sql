-- Staff commission maker/checker permissions. Existing records are preserved.
ALTER TABLE staff_acquisition.payout_attempts ADD COLUMN approval_required boolean NOT NULL DEFAULT false;
ALTER TABLE staff_acquisition.payout_attempts ALTER COLUMN approval_required SET DEFAULT true;
CREATE TABLE staff_acquisition.payout_authorizations (
  attempt_id uuid PRIMARY KEY REFERENCES staff_acquisition.payout_attempts(id) ON DELETE RESTRICT,
  authorized_by uuid NOT NULL,
  authorized_at timestamptz NOT NULL DEFAULT now(),
  reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 3 AND 500)
);
ALTER TABLE staff_acquisition.payout_authorizations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON staff_acquisition.payout_authorizations FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE staff_acquisition.admin_audit DROP CONSTRAINT admin_audit_action_check;
ALTER TABLE staff_acquisition.admin_audit ADD CONSTRAINT admin_audit_action_check CHECK(action IN (
 'provision','deactivate','identity_removed','cutoff_changed','invite','activate','invitation_revealed','invitation_replaced',
 'commission_rule_created','commission_rule_authorized','commission_earning_approved','commission_earning_reversed',
 'commission_payout_reserved','commission_payout_authorized','commission_payout_paid','commission_payout_failed','commission_recovery_received'));

-- Finance is a narrow staff capability, never a platform role.
CREATE FUNCTION staff_acquisition.require_staff_payout_reviewer() RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE workspace jsonb;
BEGIN
  BEGIN
    RETURN staff_acquisition.require_staff_admin();
  EXCEPTION WHEN insufficient_privilege THEN
    workspace:=public.get_my_staff_workspace();
    IF workspace->>'status'='ready' AND workspace->'staff'->>'workspaceRole'='finance' THEN RETURN auth.uid(); END IF;
    RAISE EXCEPTION 'Verified finance or Super Admin session required' USING ERRCODE='42501';
  END;
END;
$$;
REVOKE ALL ON FUNCTION staff_acquisition.require_staff_payout_reviewer() FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION staff_acquisition.payout_evidence_current(p_attempt_id uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT EXISTS(SELECT FROM staff_acquisition.payout_attempts a WHERE a.id=p_attempt_id
    AND NOT EXISTS(SELECT FROM staff_acquisition.payout_resolutions r WHERE r.attempt_id=a.id)
    AND EXISTS(SELECT FROM staff_acquisition.payout_allocations x WHERE x.attempt_id=a.id)
    AND NOT EXISTS(SELECT FROM staff_acquisition.commission_ledger_rows l WHERE l.staff_id=a.staff_id AND (l.recovery_minor>0 OR l.paid_review_minor>0))
    AND NOT EXISTS(SELECT FROM staff_acquisition.payout_allocations x
      LEFT JOIN staff_acquisition.commission_ledger_rows l ON l.earning_id=x.earning_id
      WHERE x.attempt_id=a.id AND l.status IS DISTINCT FROM 'approved'));
$$;
REVOKE ALL ON FUNCTION staff_acquisition.payout_evidence_current(uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.staff_finance_authorize_commission_payout(p_attempt_id uuid,p_reason text,p_attested boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=staff_acquisition.require_staff_payout_reviewer(); a staff_acquisition.payout_attempts;
  owner_id uuid; z staff_acquisition.payout_authorizations;
BEGIN
  SELECT * INTO a FROM staff_acquisition.payout_attempts WHERE id=p_attempt_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unknown payout attempt' USING ERRCODE='22023'; END IF;
  SELECT auth_user_id INTO owner_id FROM staff_acquisition.staff_directory WHERE id=a.staff_id FOR UPDATE;
  IF owner_id=actor OR a.created_by=actor THEN RAISE EXCEPTION 'Independent reviewer required' USING ERRCODE='42501'; END IF;
  IF p_attested IS DISTINCT FROM true OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 3 AND 500
  THEN RAISE EXCEPTION 'Verified review and audit reason required' USING ERRCODE='22023'; END IF;
  SELECT * INTO z FROM staff_acquisition.payout_authorizations WHERE attempt_id=a.id;
  IF FOUND THEN
    IF z.authorized_by=actor AND z.reason=btrim(p_reason) THEN RETURN false; END IF;
    RAISE EXCEPTION 'Payout already authorized; original record retained' USING ERRCODE='22023';
  END IF;
  IF NOT a.approval_required THEN RAISE EXCEPTION 'Legacy attempts may only be reconciled, not newly authorized' USING ERRCODE='22023'; END IF;
  PERFORM e.id FROM staff_acquisition.commission_earnings e JOIN staff_acquisition.payout_allocations x ON x.earning_id=e.id
    WHERE x.attempt_id=a.id ORDER BY e.id FOR UPDATE OF e;
  IF NOT staff_acquisition.payout_evidence_current(a.id) THEN RAISE EXCEPTION 'Payout evidence changed or attempt is resolved' USING ERRCODE='22023'; END IF;
  INSERT INTO staff_acquisition.payout_authorizations(attempt_id,authorized_by,reason) VALUES(a.id,actor,btrim(p_reason));
  INSERT INTO staff_acquisition.admin_audit(actor_id,staff_id,action,detail) VALUES(actor,a.staff_id,'commission_payout_authorized',
    jsonb_build_object('attempt_id',a.id,'amount_minor',a.amount_minor,'prepared_by',a.created_by,'reason',btrim(p_reason)));
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.staff_finance_authorize_commission_payout(uuid,text,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staff_finance_authorize_commission_payout(uuid,text,boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.staff_admin_resolve_commission_payout(p_attempt_id uuid,p_status text,p_reference text,p_paid_on date,p_evidence text,p_attested boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=staff_acquisition.require_staff_payout_reviewer(); a staff_acquisition.payout_attempts;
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
  IF p_status='paid' AND (a.created_by=actor OR (a.approval_required AND NOT EXISTS(
    SELECT FROM staff_acquisition.payout_authorizations z WHERE z.attempt_id=a.id
      AND p_paid_on >= (z.authorized_at AT TIME ZONE 'Africa/Nairobi')::date)))
  THEN RAISE EXCEPTION 'Independent prior payout authorization and reconciliation required' USING ERRCODE='42501'; END IF;
  IF p_status='failed' AND a.created_by=actor AND EXISTS(SELECT FROM staff_acquisition.payout_authorizations WHERE attempt_id=a.id)
  THEN RAISE EXCEPTION 'Independent reconciliation required after authorization' USING ERRCODE='42501'; END IF;
  PERFORM e.id FROM staff_acquisition.commission_earnings e JOIN staff_acquisition.payout_allocations x ON x.earning_id=e.id
    WHERE x.attempt_id=a.id ORDER BY e.id FOR UPDATE OF e;
  INSERT INTO staff_acquisition.payout_resolutions(attempt_id,status,reference,paid_on,evidence,resolved_by)
    VALUES(a.id,p_status,ref,p_paid_on,btrim(p_evidence),actor);
  INSERT INTO staff_acquisition.admin_audit(actor_id,staff_id,action,detail) VALUES(actor,a.staff_id,'commission_payout_'||p_status,
    jsonb_build_object('attempt_id',a.id,'amount_minor',a.amount_minor,'reference',ref,'paid_on',p_paid_on,'evidence',btrim(p_evidence)));
  RETURN true;
END;
$$;


-- All cross-staff finance access is limited to unresolved attempts, excluding the caller's own.
CREATE OR REPLACE FUNCTION staff_acquisition.payout_history(p_staff_id uuid,p_admin boolean,p_limit integer,p_offset integer)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 WITH matching AS (
   SELECT a.*,b.period,d.display_name,d.staff_code,d.auth_user_id AS recipient_user,r.status AS resolution_status,
     r.reference,r.paid_on,r.resolved_at,r.evidence,z.authorized_at,z.authorized_by,z.reason AS authorization_reason
   FROM staff_acquisition.payout_attempts a JOIN staff_acquisition.payout_batches b ON b.id=a.batch_id
   JOIN staff_acquisition.staff_directory d ON d.id=a.staff_id
   LEFT JOIN staff_acquisition.payout_resolutions r ON r.attempt_id=a.id
   LEFT JOIN staff_acquisition.payout_authorizations z ON z.attempt_id=a.id
   WHERE (p_staff_id IS NOT NULL AND a.staff_id=p_staff_id)
      OR (p_staff_id IS NULL AND p_admin AND r.attempt_id IS NULL AND d.auth_user_id IS DISTINCT FROM auth.uid())
 ), page AS (
   SELECT * FROM matching ORDER BY created_at DESC,id LIMIT least(greatest(coalesce(p_limit,25),1),25) OFFSET greatest(coalesce(p_offset,0),0)
 )
 SELECT jsonb_build_object('total',(SELECT count(*) FROM matching),
    'entries',coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.created_at DESC,t.id) FROM (
     SELECT a.id,a.period,a.amount_minor,a.method,a.created_at,coalesce(a.resolution_status,'processing') AS status,
       a.reference,a.paid_on,a.resolved_at,
       CASE WHEN p_admin THEN a.display_name END AS recipient_name,
       CASE WHEN p_admin THEN a.staff_code END AS recipient_code,
       CASE WHEN p_admin THEN a.evidence END AS resolution_evidence,
       CASE WHEN p_admin THEN a.reason END AS reservation_reason,
       CASE WHEN p_admin THEN a.authorization_reason END AS authorization_reason,
       a.authorized_at,
       CASE WHEN p_admin THEN a.created_by END AS prepared_by,
       CASE WHEN p_admin THEN a.authorized_by END AS authorized_by,
       CASE WHEN a.authorized_at IS NOT NULL THEN 'authorized' WHEN a.approval_required THEN 'awaiting_approval' ELSE 'legacy' END AS approval_status,
       (a.authorized_at IS NOT NULL AND staff_acquisition.payout_evidence_current(a.id)) AS eligible_now,
       (p_admin AND a.resolution_status IS NULL AND a.approval_required AND a.authorized_at IS NULL
          AND a.created_by<>auth.uid() AND a.recipient_user IS DISTINCT FROM auth.uid()
          AND staff_acquisition.payout_evidence_current(a.id)) AS can_authorize,
       (p_admin AND a.resolution_status IS NULL AND (a.authorized_at IS NOT NULL OR NOT a.approval_required)
          AND a.created_by<>auth.uid() AND a.recipient_user IS DISTINCT FROM auth.uid()) AS can_record_paid,
       (p_admin AND a.resolution_status IS NULL AND (a.created_by<>auth.uid() OR a.authorized_at IS NULL)
          AND a.recipient_user IS DISTINCT FROM auth.uid()) AS can_record_failed,
       (SELECT jsonb_agg(jsonb_build_object('earning_id',x.earning_id,'acquisition_type',e.acquisition_type,'amount_minor',x.amount_minor) ORDER BY x.earning_id)
          FROM staff_acquisition.payout_allocations x JOIN staff_acquisition.commission_earnings e ON e.id=x.earning_id WHERE x.attempt_id=a.id) AS allocations
     FROM page a
    ) t),'[]'::jsonb));
$$;

CREATE FUNCTION public.staff_finance_commission_payout_queue(p_limit integer DEFAULT 25,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM staff_acquisition.require_staff_payout_reviewer();
  RETURN staff_acquisition.payout_history(NULL,true,p_limit,p_offset);
END;
$$;
REVOKE ALL ON FUNCTION public.staff_finance_commission_payout_queue(integer,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staff_finance_commission_payout_queue(integer,integer) TO authenticated;
