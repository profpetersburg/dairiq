-- Staff manager workspaces (staging). Explicit reporting relationships; managers have read-only sales KPIs,
-- never access to subordinate commission amounts, payment evidence, payout details or admin controls.
CREATE INDEX staff_directory_manager_idx ON staff_acquisition.staff_directory(manager_id) WHERE manager_id IS NOT NULL;
ALTER TABLE staff_acquisition.admin_audit DROP CONSTRAINT admin_audit_action_check;
ALTER TABLE staff_acquisition.admin_audit ADD CONSTRAINT admin_audit_action_check CHECK(action IN (
 'provision','deactivate','identity_removed','cutoff_changed','invite','activate','invitation_revealed','invitation_replaced',
 'commission_rule_created','commission_rule_authorized','commission_earning_approved','commission_earning_reversed',
 'commission_payout_reserved','commission_payout_authorized','commission_payout_paid','commission_payout_failed','commission_recovery_received',
 'sales_target_changed','reporting_line_changed'));

-- Role levels make cycles impossible. An agent may report directly to a regional manager or to a
-- sales manager, who may report only to a regional manager. Territory is a label, not authorization.
CREATE FUNCTION staff_acquisition.valid_reporting_line(p_employee_role text,p_manager_role text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$
  SELECT coalesce((p_employee_role='sales_agent' AND p_manager_role IN ('sales_manager','regional_manager'))
    OR (p_employee_role='sales_manager' AND p_manager_role='regional_manager'),false)
$$;
REVOKE ALL ON FUNCTION staff_acquisition.valid_reporting_line(text,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.staff_admin_team_options(p_staff_id uuid,p_search text DEFAULT '',p_limit integer DEFAULT 25,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE employee staff_acquisition.staff_directory; result jsonb;
BEGIN
  PERFORM staff_acquisition.require_staff_admin();
  SELECT * INTO employee FROM staff_acquisition.staff_directory WHERE id=p_staff_id;
  IF NOT FOUND OR employee.status NOT IN ('active','invited') OR employee.workspace_role NOT IN ('sales_agent','sales_manager','regional_manager')
  THEN RAISE EXCEPTION 'Only active or invited sales staff can be assigned' USING ERRCODE='22023'; END IF;
  WITH choices AS MATERIALIZED (
    SELECT id,display_name,staff_code,workspace_role,territory FROM staff_acquisition.staff_directory
    WHERE status='active' AND id<>employee.id
      AND staff_acquisition.valid_reporting_line(employee.workspace_role,workspace_role)
      AND (coalesce(btrim(p_search),'')='' OR strpos(lower(display_name||' '||staff_code||' '||coalesce(territory,'')),lower(left(btrim(p_search),150)))>0)
  ), page AS (
    SELECT * FROM choices ORDER BY display_name,staff_code,id
    LIMIT least(greatest(coalesce(p_limit,25),1),50) OFFSET greatest(coalesce(p_offset,0),0)
  )
  SELECT jsonb_build_object(
    'currentManager',(SELECT jsonb_build_object('id',m.id,'name',m.display_name,'staffCode',m.staff_code,
      'workspaceRole',m.workspace_role,'status',m.status,'territory',m.territory)
      FROM staff_acquisition.staff_directory m WHERE m.id=employee.manager_id),
    'territory',employee.territory,
    'total',(SELECT count(*) FROM choices),
    'managers',coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'name',display_name,'staffCode',staff_code,
      'workspaceRole',workspace_role,'territory',territory) ORDER BY display_name,staff_code,id) FROM page),'[]'::jsonb))
    INTO result;
  RETURN result;
END;
$$;

CREATE FUNCTION public.staff_admin_assign_manager(p_staff_id uuid,p_manager_id uuid,p_expected_manager_id uuid,
  p_territory text,p_expected_territory text,p_reason text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=staff_acquisition.require_staff_admin(); employee staff_acquisition.staff_directory;
  manager staff_acquisition.staff_directory; next_territory text:=nullif(btrim(p_territory),'');
BEGIN
  IF p_staff_id IS NULL OR p_manager_id=p_staff_id OR length(coalesce(next_territory,''))>150
    OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 3 AND 500
  THEN RAISE EXCEPTION 'Invalid reporting line, territory or audit reason' USING ERRCODE='22023'; END IF;
  -- Lock both directory rows in stable order to serialize against reassignment/deactivation.
  PERFORM id FROM staff_acquisition.staff_directory
    WHERE id IN (p_staff_id,p_manager_id) ORDER BY id FOR UPDATE;
  SELECT * INTO employee FROM staff_acquisition.staff_directory WHERE id=p_staff_id;
  IF NOT FOUND OR employee.status NOT IN ('active','invited') OR employee.workspace_role NOT IN ('sales_agent','sales_manager','regional_manager')
  THEN RAISE EXCEPTION 'Only active or invited sales staff can be assigned' USING ERRCODE='22023'; END IF;
  IF employee.manager_id IS DISTINCT FROM p_expected_manager_id OR employee.territory IS DISTINCT FROM p_expected_territory
  THEN RAISE EXCEPTION 'Reporting line changed; refresh before editing' USING ERRCODE='40001'; END IF;
  IF p_manager_id IS NOT NULL THEN
    SELECT * INTO manager FROM staff_acquisition.staff_directory WHERE id=p_manager_id;
    IF NOT FOUND OR manager.status<>'active' OR NOT staff_acquisition.valid_reporting_line(employee.workspace_role,manager.workspace_role)
    THEN RAISE EXCEPTION 'Choose an active manager with the appropriate role' USING ERRCODE='22023'; END IF;
  END IF;
  IF employee.manager_id IS NOT DISTINCT FROM p_manager_id AND employee.territory IS NOT DISTINCT FROM next_territory THEN RETURN false; END IF;
  UPDATE staff_acquisition.staff_directory SET manager_id=p_manager_id,territory=next_territory WHERE id=p_staff_id;
  INSERT INTO staff_acquisition.admin_audit(actor_id,staff_id,action,detail) VALUES(actor,p_staff_id,'reporting_line_changed',
    jsonb_build_object('previous_manager_id',employee.manager_id,'manager_id',p_manager_id,
      'previous_territory',employee.territory,'territory',next_territory,'reason',btrim(p_reason)));
  RETURN true;
END;
$$;

-- Current team only; deactivated subordinates' historical performance remains visible while assigned.
-- A regional manager sees direct sales staff plus agents of directly assigned active sales managers.
-- Reassignment changes access, not historical attribution, target versions or earned commissions.
CREATE FUNCTION staff_acquisition.manager_team(p_manager_id uuid)
RETURNS TABLE(staff_id uuid) LANGUAGE sql STABLE SET search_path='' AS $$
  WITH manager AS (
    SELECT id,workspace_role FROM staff_acquisition.staff_directory
    WHERE id=p_manager_id AND status='active' AND workspace_role IN ('sales_manager','regional_manager')
  ), direct AS (
    SELECT e.id,e.workspace_role,e.status FROM staff_acquisition.staff_directory e
    JOIN manager m ON e.manager_id=m.id
    WHERE staff_acquisition.valid_reporting_line(e.workspace_role,m.workspace_role)
  )
  SELECT id FROM direct
  UNION
  SELECT e.id FROM staff_acquisition.staff_directory e JOIN direct d ON e.manager_id=d.id
    JOIN manager m ON m.workspace_role='regional_manager'
    WHERE d.workspace_role='sales_manager' AND d.status='active' AND e.workspace_role='sales_agent'
$$;
REVOKE ALL ON FUNCTION staff_acquisition.manager_team(uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Read-only scoped acquisition metrics. Qualification uses commercial evidence, never earnings.
-- Target performance uses each staff/category's pinned rule and sums remaining per category.
CREATE FUNCTION public.get_my_staff_team_report(p_period date,p_limit integer DEFAULT 25,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor_staff staff_acquisition.staff_directory; end_day date; result jsonb;
  local_month date:=date_trunc('month',now() AT TIME ZONE 'Africa/Nairobi')::date;
BEGIN
  IF public.get_my_staff_workspace()->>'status' IS DISTINCT FROM 'ready'
  THEN RAISE EXCEPTION 'Verified staff session required' USING ERRCODE='42501'; END IF;
  SELECT * INTO actor_staff FROM staff_acquisition.staff_directory WHERE auth_user_id=auth.uid() AND status='active';
  IF NOT FOUND OR actor_staff.workspace_role NOT IN ('sales_manager','regional_manager')
  THEN RAISE EXCEPTION 'Sales or regional manager access required' USING ERRCODE='42501'; END IF;
  IF p_period IS NULL OR p_period<date '2000-01-01' OR extract(day FROM p_period)<>1 OR p_period>local_month
  THEN RAISE EXCEPTION 'Select a valid Nairobi calendar month' USING ERRCODE='22023'; END IF;
  end_day:=(p_period+interval '1 month')::date;
  WITH scope AS MATERIALIZED (
    SELECT s.id,s.staff_code,s.display_name,s.territory,s.status,s.workspace_role,s.manager_id
    FROM staff_acquisition.manager_team(actor_staff.id) t JOIN staff_acquisition.staff_directory s ON s.id=t.staff_id
  ), types(acquisition_type,ordinal) AS (VALUES ('farmer',1),('driver',2),('vet',3),('supplier',4)),
  rules AS MATERIALIZED (
    SELECT DISTINCT ON (acquisition_type) acquisition_type,threshold FROM staff_acquisition.rule_versions
    WHERE approval_state='draft' ORDER BY acquisition_type,version DESC
  ), targets AS MATERIALIZED (
    SELECT DISTINCT ON (r.staff_id,r.acquisition_type) r.staff_id,r.acquisition_type,r.target_count,r.threshold
    FROM staff_acquisition.monthly_target_revisions r JOIN scope s ON s.id=r.staff_id
    WHERE r.period=p_period ORDER BY r.staff_id,r.acquisition_type,r.revision DESC
  ), cohort AS MATERIALIZED (
    SELECT a.staff_id,a.acquisition_type,a.subject_id FROM staff_acquisition.attributions a
    JOIN scope s ON s.id=a.staff_id
    WHERE a.attributed_at>=(p_period::timestamp AT TIME ZONE 'Africa/Nairobi')
      AND a.attributed_at<(end_day::timestamp AT TIME ZONE 'Africa/Nairobi') AND a.attributed_at<=now()
  ), progress AS MATERIALIZED (
    SELECT a.staff_id,a.acquisition_type,a.subject_id,count(v.event_id) AS completed
    FROM cohort a LEFT JOIN staff_acquisition.qualified_activity v ON v.staff_id=a.staff_id
      AND v.acquisition_type=a.acquisition_type AND v.subject_id=a.subject_id AND v.event_at<=now()
    GROUP BY a.staff_id,a.acquisition_type,a.subject_id
  ), referrals AS (
    SELECT p.staff_id,p.acquisition_type,count(*) AS referred,
      count(*) FILTER (WHERE p.completed>=r.threshold) AS qualified,
      count(*) FILTER (WHERE t.target_count IS NOT NULL AND p.completed>=t.threshold) AS target_actual
    FROM progress p LEFT JOIN rules r USING(acquisition_type)
    LEFT JOIN targets t ON t.staff_id=p.staff_id AND t.acquisition_type=p.acquisition_type
    GROUP BY p.staff_id,p.acquisition_type
  ), sales AS (
    SELECT q.staff_id,count(*) AS first_sales,coalesce(sum(q.amount_minor),0) AS first_sales_minor
    FROM staff_acquisition.qualified_activity q JOIN scope s ON s.id=q.staff_id
    WHERE q.acquisition_type='farmer' AND q.event_at>=(p_period::timestamp AT TIME ZONE 'Africa/Nairobi')
      AND q.event_at<(end_day::timestamp AT TIME ZONE 'Africa/Nairobi') AND q.event_at<=now()
    GROUP BY q.staff_id
  ), metrics AS MATERIALIZED (
    SELECT s.id AS staff_id,t.acquisition_type,t.ordinal,
      coalesce(r.referred,0) AS referred,coalesce(r.qualified,0) AS qualified,
      coalesce(g.target_count,0) AS target,
      CASE WHEN g.target_count IS NOT NULL THEN coalesce(r.target_actual,0) ELSE 0 END AS target_actual,
      CASE WHEN g.target_count IS NOT NULL THEN greatest(g.target_count-coalesce(r.target_actual,0),0) ELSE 0 END AS remaining,
      CASE WHEN g.target_count IS NOT NULL THEN 1 ELSE 0 END AS configured
    FROM scope s CROSS JOIN types t
    LEFT JOIN referrals r ON r.staff_id=s.id AND r.acquisition_type=t.acquisition_type
    LEFT JOIN targets g ON g.staff_id=s.id AND g.acquisition_type=t.acquisition_type
  ), rollup AS MATERIALIZED (
    SELECT s.id,s.staff_code,s.display_name,s.territory,s.status,s.workspace_role,s.manager_id,
      coalesce(sum(m.referred),0) AS referred,coalesce(sum(m.qualified),0) AS qualified,
      coalesce(sum(m.target),0) AS target,coalesce(sum(m.target_actual),0) AS target_actual,
      coalesce(sum(m.remaining),0) AS remaining,coalesce(sum(m.configured),0) AS configured,
      coalesce(v.first_sales,0) AS first_sales,coalesce(v.first_sales_minor,0) AS first_sales_minor
    FROM scope s LEFT JOIN metrics m ON m.staff_id=s.id LEFT JOIN sales v ON v.staff_id=s.id
    GROUP BY s.id,s.staff_code,s.display_name,s.territory,s.status,s.workspace_role,s.manager_id,v.first_sales,v.first_sales_minor
  ), categories AS (
    SELECT t.acquisition_type,t.ordinal,coalesce(sum(m.referred),0) AS referred,coalesce(sum(m.qualified),0) AS qualified,
      coalesce(sum(m.target),0) AS target,coalesce(sum(m.target_actual),0) AS target_actual,
      coalesce(sum(m.remaining),0) AS remaining,coalesce(sum(m.configured),0) AS configured
    FROM types t LEFT JOIN metrics m USING(acquisition_type) GROUP BY t.acquisition_type,t.ordinal
  ), page AS (
    SELECT * FROM rollup ORDER BY qualified DESC,referred DESC,staff_code,id
    LIMIT least(greatest(coalesce(p_limit,25),1),25) OFFSET greatest(coalesce(p_offset,0),0)
  )
  SELECT jsonb_build_object('period',p_period,'asOf',now(),'workspaceRole',actor_staff.workspace_role,
    'totalStaff',(SELECT count(*) FROM rollup),
    'summary',(SELECT jsonb_build_object('referred',coalesce(sum(referred),0),'qualified',coalesce(sum(qualified),0),
      'target',coalesce(sum(target),0),'targetActual',coalesce(sum(target_actual),0),'remaining',coalesce(sum(remaining),0),
      'configured',coalesce(sum(configured),0),'firstSales',coalesce(sum(first_sales),0),
      'firstSalesMinor',coalesce(sum(first_sales_minor),0)::text) FROM rollup),
    'categories',(SELECT jsonb_agg(jsonb_build_object('acquisitionType',acquisition_type,'referred',referred,'qualified',qualified,
      'target',target,'targetActual',target_actual,'remaining',remaining,'configured',configured) ORDER BY ordinal) FROM categories),
    'staff',coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id,'staffCode',p.staff_code,'name',p.display_name,'territory',p.territory,
      'status',p.status,'workspaceRole',p.workspace_role,
      'managerName',CASE WHEN p.manager_id=actor_staff.id THEN actor_staff.display_name ELSE (SELECT d.display_name FROM scope d WHERE d.id=p.manager_id) END,
      'referred',p.referred,'qualified',p.qualified,'target',p.target,'targetActual',p.target_actual,'remaining',p.remaining,'configured',p.configured,
      'firstSales',p.first_sales,'firstSalesMinor',p.first_sales_minor::text) ORDER BY p.qualified DESC,p.referred DESC,p.staff_code,p.id) FROM page p),'[]'::jsonb))
    INTO result;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.staff_admin_team_options(uuid,text,integer,integer),
  public.staff_admin_assign_manager(uuid,uuid,uuid,text,text,text),public.get_my_staff_team_report(date,integer,integer)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staff_admin_team_options(uuid,text,integer,integer),
  public.staff_admin_assign_manager(uuid,uuid,uuid,text,text,text),public.get_my_staff_team_report(date,integer,integer)
  TO authenticated;
