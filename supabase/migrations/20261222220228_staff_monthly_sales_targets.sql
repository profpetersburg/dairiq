-- Staff sales targets: immutable monthly target revisions, read-only achievement reporting.
-- Targets count referrals attributed in the selected Nairobi month that meet the pinned
-- qualification threshold today. This is a cohort KPI, never a commission or payout trigger.
CREATE TABLE staff_acquisition.monthly_target_revisions (
  staff_id uuid NOT NULL REFERENCES staff_acquisition.staff_directory(id) ON DELETE RESTRICT,
  period date NOT NULL CHECK(extract(day FROM period)=1),
  acquisition_type text NOT NULL CHECK(acquisition_type IN ('farmer','driver','vet','supplier')),
  revision integer NOT NULL CHECK(revision>0),
  target_count integer CHECK(target_count BETWEEN 1 AND 1000000),
  rule_id uuid NOT NULL REFERENCES staff_acquisition.rule_versions(id) ON DELETE RESTRICT,
  rule_version integer NOT NULL CHECK(rule_version>0),
  threshold integer NOT NULL CHECK(threshold>0),
  reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 3 AND 500),
  set_by uuid NOT NULL,
  set_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(staff_id,period,acquisition_type,revision)
);
CREATE INDEX staff_monthly_target_period ON staff_acquisition.monthly_target_revisions(period,staff_id,acquisition_type,revision DESC);
ALTER TABLE staff_acquisition.monthly_target_revisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON staff_acquisition.monthly_target_revisions FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE staff_acquisition.admin_audit DROP CONSTRAINT admin_audit_action_check;
ALTER TABLE staff_acquisition.admin_audit ADD CONSTRAINT admin_audit_action_check CHECK(action IN (
 'provision','deactivate','identity_removed','cutoff_changed','invite','activate','invitation_revealed','invitation_replaced',
 'commission_rule_created','commission_rule_authorized','commission_earning_approved','commission_earning_reversed',
 'commission_payout_reserved','commission_payout_authorized','commission_payout_paid','commission_payout_failed','commission_recovery_received',
 'sales_target_changed'));

-- Serialize against concurrent editors/deactivation with the recipient directory lock.
-- Optimistic version prevents stale edits silently overwriting a colleague's target.
-- Null count explicitly removes a configured target by appending a revision, never deleting history.
CREATE FUNCTION public.staff_admin_set_monthly_target(p_staff_id uuid,p_period date,p_acquisition_type text,p_target_count numeric,p_expected_revision integer,p_reason text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=staff_acquisition.require_staff_admin(); current_month date:=date_trunc('month',now() AT TIME ZONE 'Africa/Nairobi')::date;
  staff_status text; previous staff_acquisition.monthly_target_revisions; selected_rule staff_acquisition.rule_versions; next_revision integer;
BEGIN
  IF p_period IS NULL OR extract(day FROM p_period)<>1 OR p_period<current_month OR p_period>(current_month+interval '12 months')::date
     OR p_acquisition_type IS NULL OR p_acquisition_type NOT IN ('farmer','driver','vet','supplier')
     OR p_expected_revision IS NULL OR p_expected_revision<0
     OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 3 AND 500
     OR (p_target_count IS NOT NULL AND (p_target_count<1 OR p_target_count>1000000 OR trunc(p_target_count)<>p_target_count))
  THEN RAISE EXCEPTION 'Invalid target, reason, revision or planning month' USING ERRCODE='22023'; END IF;
  SELECT status INTO staff_status FROM staff_acquisition.staff_directory WHERE id=p_staff_id FOR UPDATE;
  IF NOT FOUND OR staff_status NOT IN ('active','invited')
  THEN RAISE EXCEPTION 'Targets can only be changed for active or invited staff' USING ERRCODE='22023'; END IF;
  SELECT * INTO previous FROM staff_acquisition.monthly_target_revisions
    WHERE staff_id=p_staff_id AND period=p_period AND acquisition_type=p_acquisition_type ORDER BY revision DESC LIMIT 1;
  IF coalesce(previous.revision,0)<>p_expected_revision
  THEN RAISE EXCEPTION 'Target changed since it was loaded; refresh before editing' USING ERRCODE='40001'; END IF;
  IF previous.revision IS NULL AND p_target_count IS NULL
  THEN RAISE EXCEPTION 'No target exists to remove' USING ERRCODE='22023'; END IF;
  IF previous.revision IS NOT NULL AND previous.target_count IS NOT DISTINCT FROM p_target_count::integer
  THEN RETURN previous.revision; END IF;
  IF previous.revision IS NULL THEN
    SELECT * INTO selected_rule FROM staff_acquisition.rule_versions WHERE acquisition_type=p_acquisition_type
      AND approval_state='draft' ORDER BY version DESC LIMIT 1;
    IF NOT FOUND THEN RAISE EXCEPTION 'Configure an acquisition qualification rule before assigning targets' USING ERRCODE='22023'; END IF;
  ELSE
    -- Preserve the exact first assigned threshold for this person/type/month, including after removal.
    selected_rule.id:=previous.rule_id;
    selected_rule.version:=previous.rule_version;
    selected_rule.threshold:=previous.threshold;
  END IF;
  next_revision:=coalesce(previous.revision,0)+1;
  INSERT INTO staff_acquisition.monthly_target_revisions(staff_id,period,acquisition_type,revision,target_count,rule_id,rule_version,threshold,reason,set_by)
    VALUES(p_staff_id,p_period,p_acquisition_type,next_revision,p_target_count::integer,selected_rule.id,selected_rule.version,selected_rule.threshold,btrim(p_reason),actor);
  INSERT INTO staff_acquisition.admin_audit(actor_id,staff_id,action,detail)
    VALUES(actor,p_staff_id,'sales_target_changed',jsonb_build_object('period',p_period,'acquisition_type',p_acquisition_type,
      'revision',next_revision,'previous_target',previous.target_count,'target',p_target_count::integer,
      'rule_id',selected_rule.id,'threshold',selected_rule.threshold,'reason',btrim(p_reason)));
  RETURN next_revision;
END;
$$;
REVOKE ALL ON FUNCTION public.staff_admin_set_monthly_target(uuid,date,text,numeric,integer,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staff_admin_set_monthly_target(uuid,date,text,numeric,integer,text) TO authenticated;

CREATE FUNCTION staff_acquisition.monthly_target_report(p_staff_id uuid,p_period date,p_admin boolean,p_limit integer,p_offset integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE current_month date:=date_trunc('month',now() AT TIME ZONE 'Africa/Nairobi')::date; end_day date; result jsonb;
BEGIN
  IF p_period IS NULL OR p_period<date '2000-01-01' OR extract(day FROM p_period)<>1
    OR p_period>(current_month+interval '12 months')::date
  THEN RAISE EXCEPTION 'Select a valid Nairobi month within the planning horizon' USING ERRCODE='22023'; END IF;
  IF p_staff_id IS NOT NULL AND NOT EXISTS(SELECT FROM staff_acquisition.staff_directory WHERE id=p_staff_id)
  THEN RAISE EXCEPTION 'Unknown staff' USING ERRCODE='22023'; END IF;
  end_day:=(p_period+interval '1 month')::date;
  WITH scope AS MATERIALIZED (
    SELECT id,staff_code,display_name,status,territory FROM staff_acquisition.staff_directory WHERE p_staff_id IS NULL OR id=p_staff_id
  ), types(acquisition_type,ordinal) AS (VALUES ('farmer',1),('driver',2),('vet',3),('supplier',4)),
  latest AS MATERIALIZED (
    SELECT DISTINCT ON (r.staff_id,r.acquisition_type) r.*
    FROM staff_acquisition.monthly_target_revisions r JOIN scope s ON s.id=r.staff_id WHERE r.period=p_period
    ORDER BY r.staff_id,r.acquisition_type,r.revision DESC
  ), qualified AS MATERIALIZED (
    SELECT t.staff_id,t.acquisition_type,count(*) FILTER(WHERE q.progress>=t.threshold) AS actual
    FROM latest t JOIN staff_acquisition.attributions a ON a.staff_id=t.staff_id AND a.acquisition_type=t.acquisition_type
      AND a.attributed_at>=(p_period::timestamp AT TIME ZONE 'Africa/Nairobi')
      AND a.attributed_at<(end_day::timestamp AT TIME ZONE 'Africa/Nairobi') AND a.attributed_at<=now()
    LEFT JOIN LATERAL (
      SELECT count(*) AS progress FROM staff_acquisition.qualified_activity v
      WHERE v.staff_id=a.staff_id AND v.acquisition_type=a.acquisition_type AND v.subject_id=a.subject_id AND v.event_at<=now()
    ) q ON true WHERE t.target_count IS NOT NULL
    GROUP BY t.staff_id,t.acquisition_type
  ), metrics AS MATERIALIZED (
    SELECT l.staff_id,l.acquisition_type,l.target_count,l.revision,l.threshold,l.rule_version,l.set_at,
      coalesce(q.actual,0) AS actual,
      CASE WHEN l.target_count IS NULL THEN 0 ELSE greatest(l.target_count-coalesce(q.actual,0),0) END AS remaining
    FROM latest l LEFT JOIN qualified q USING(staff_id,acquisition_type)
  ), staff_totals AS MATERIALIZED (
    SELECT s.id,s.staff_code,s.display_name,s.status,s.territory,
      count(m.target_count) AS configured,coalesce(sum(m.target_count),0) AS target,
      coalesce(sum(m.actual),0) AS actual,coalesce(sum(m.remaining),0) AS remaining
    FROM scope s LEFT JOIN metrics m ON m.staff_id=s.id
    GROUP BY s.id,s.staff_code,s.display_name,s.status,s.territory
  ), category_totals AS (
    SELECT t.acquisition_type,t.ordinal,count(m.target_count) AS configured,
      coalesce(sum(m.target_count),0) AS target,coalesce(sum(m.actual),0) AS actual,coalesce(sum(m.remaining),0) AS remaining,
      -- Only an individual report may expose revision and threshold; a team can have different pinned thresholds.
      CASE WHEN p_staff_id IS NOT NULL THEN max(m.revision) ELSE NULL END AS revision,
      CASE WHEN p_staff_id IS NOT NULL THEN max(m.threshold) ELSE NULL END AS threshold,
      CASE WHEN p_staff_id IS NOT NULL THEN max(m.rule_version) ELSE NULL END AS rule_version,
      CASE WHEN p_staff_id IS NOT NULL THEN max(m.set_at) ELSE NULL END AS set_at
    FROM types t LEFT JOIN metrics m USING(acquisition_type)
    GROUP BY t.acquisition_type,t.ordinal
  ), staff_page AS (
    SELECT * FROM staff_totals ORDER BY configured DESC,staff_code,id
    LIMIT least(greatest(coalesce(p_limit,25),1),25) OFFSET greatest(coalesce(p_offset,0),0)
  )
  SELECT jsonb_build_object('period',p_period,'asOf',now(),
    'editable',p_admin AND p_staff_id IS NOT NULL AND p_period>=current_month
      AND EXISTS(SELECT FROM scope WHERE status IN ('active','invited')),
    'summary',(SELECT jsonb_build_object('target',coalesce(sum(target),0),'actual',coalesce(sum(actual),0),
      'remaining',coalesce(sum(remaining),0),'configured',coalesce(sum(configured),0),
      'targetedStaff',count(*) FILTER(WHERE configured>0)) FROM staff_totals),
    'categories',(SELECT jsonb_agg(jsonb_build_object('acquisitionType',c.acquisition_type,'target',c.target,'actual',c.actual,
       'remaining',c.remaining,'configured',c.configured,'revision',coalesce(c.revision,0),'threshold',c.threshold,
       'ruleVersion',c.rule_version,'setAt',c.set_at,
       'history',CASE WHEN p_admin AND p_staff_id IS NOT NULL THEN coalesce((
         SELECT jsonb_agg(jsonb_build_object('revision',h.revision,'target',h.target_count,'reason',h.reason,
           'setAt',h.set_at,'setBy',h.set_by) ORDER BY h.revision DESC)
         FROM (SELECT r.revision,r.target_count,r.reason,r.set_at,r.set_by
           FROM staff_acquisition.monthly_target_revisions r WHERE r.staff_id=p_staff_id AND r.period=p_period AND r.acquisition_type=c.acquisition_type
           ORDER BY r.revision DESC LIMIT 10) h),'[]'::jsonb) ELSE '[]'::jsonb END)
       ORDER BY c.ordinal) FROM category_totals c),
    'totalStaff',CASE WHEN p_admin AND p_staff_id IS NULL THEN (SELECT count(*) FROM staff_totals) ELSE 0 END,
    'staff',CASE WHEN p_admin AND p_staff_id IS NULL THEN coalesce((SELECT jsonb_agg(jsonb_build_object(
      'id',id,'staffCode',staff_code,'displayName',display_name,'status',status,'territory',territory,
      'target',target,'actual',actual,'remaining',remaining,'configured',configured) ORDER BY configured DESC,staff_code,id) FROM staff_page),'[]'::jsonb)
      ELSE '[]'::jsonb END)
  INTO result;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION staff_acquisition.monthly_target_report(uuid,date,boolean,integer,integer) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.staff_admin_monthly_targets(p_period date,p_staff_id uuid DEFAULT NULL,p_limit integer DEFAULT 25,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM staff_acquisition.require_staff_admin();
  RETURN staff_acquisition.monthly_target_report(p_staff_id,p_period,true,p_limit,p_offset);
END;
$$;
CREATE FUNCTION public.get_my_staff_monthly_targets(p_period date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE owner_id uuid;
BEGIN
  IF public.get_my_staff_workspace()->>'status' IS DISTINCT FROM 'ready'
  THEN RAISE EXCEPTION 'Verified staff session required' USING ERRCODE='42501'; END IF;
  SELECT id INTO owner_id FROM staff_acquisition.staff_directory WHERE auth_user_id=auth.uid() AND status='active';
  IF owner_id IS NULL THEN RAISE EXCEPTION 'Verified staff session required' USING ERRCODE='42501'; END IF;
  RETURN staff_acquisition.monthly_target_report(owner_id,p_period,false,1,0);
END;
$$;
REVOKE ALL ON FUNCTION public.staff_admin_monthly_targets(date,uuid,integer,integer),public.get_my_staff_monthly_targets(date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staff_admin_monthly_targets(date,uuid,integer,integer),public.get_my_staff_monthly_targets(date) TO authenticated;
