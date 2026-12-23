-- Read-only monthly staff acquisition and commission performance.
-- A referral cohort uses the selected Nairobi calendar month; qualification is evaluated NOW
-- with the same activity evidence and latest rule threshold as the commission preview.
-- Cash/ledger movements use their own effective dates, not the referral cohort.
CREATE FUNCTION staff_acquisition.sales_performance(p_staff_id uuid,p_period date,p_limit integer,p_offset integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE end_day date; result jsonb;
BEGIN
  IF p_period IS NULL OR p_period<date '2000-01-01' OR extract(day FROM p_period)<>1
     OR p_period>date_trunc('month',now() AT TIME ZONE 'Africa/Nairobi')::date
  THEN RAISE EXCEPTION 'Select a valid Nairobi calendar month through the current month' USING ERRCODE='22023'; END IF;
  IF p_staff_id IS NOT NULL AND NOT EXISTS(SELECT FROM staff_acquisition.staff_directory WHERE id=p_staff_id)
  THEN RAISE EXCEPTION 'Unknown staff' USING ERRCODE='22023'; END IF;
  end_day:=(p_period+interval '1 month')::date;
  WITH scope AS MATERIALIZED (
    SELECT id,staff_code,display_name,territory,status FROM staff_acquisition.staff_directory
    WHERE p_staff_id IS NULL OR id=p_staff_id
  ), types(acquisition_type,ordinal) AS (
    VALUES ('farmer',1),('driver',2),('vet',3),('supplier',4)
  ), rules AS MATERIALIZED (
    SELECT DISTINCT ON (acquisition_type) acquisition_type,threshold
    FROM staff_acquisition.rule_versions WHERE approval_state='draft'
    ORDER BY acquisition_type,version DESC
  ), cohort AS MATERIALIZED (
    SELECT a.staff_id,a.acquisition_type,a.subject_id,r.threshold
    FROM staff_acquisition.attributions a JOIN scope s ON s.id=a.staff_id
    LEFT JOIN rules r USING(acquisition_type)
    WHERE a.attributed_at>=(p_period::timestamp AT TIME ZONE 'Africa/Nairobi')
      AND a.attributed_at<(end_day::timestamp AT TIME ZONE 'Africa/Nairobi')
      AND a.attributed_at<=now()
  ), qualification AS MATERIALIZED (
    SELECT a.staff_id,a.acquisition_type,a.threshold,
      coalesce(q.progress,0)>=a.threshold AS qualified,
      coalesce(q.first_amount,0) AS first_amount
    FROM cohort a LEFT JOIN LATERAL (
      SELECT count(*) AS progress,max(v.amount_minor) AS first_amount
      FROM staff_acquisition.qualified_activity v
      WHERE v.acquisition_type=a.acquisition_type AND v.subject_id=a.subject_id AND v.staff_id=a.staff_id AND v.event_at<=now()
    ) q ON true
  ), referral_stats AS (
    SELECT staff_id,acquisition_type,count(*) AS referred,count(*) FILTER(WHERE qualified) AS qualified,
      count(*) FILTER(WHERE threshold IS NULL) AS unconfigured,
      coalesce(sum(first_amount) FILTER(WHERE qualified AND acquisition_type='farmer'),0) AS first_subscription_minor
    FROM qualification GROUP BY staff_id,acquisition_type
  ), financial_stats AS (
    SELECT e.staff_id,e.acquisition_type,
      coalesce(sum(e.amount_minor) FILTER(WHERE e.kind='earned'),0) AS earned_minor,
      coalesce(sum(e.amount_minor) FILTER(WHERE e.kind='reversed'),0) AS reversed_minor,
      coalesce(sum(e.amount_minor) FILTER(WHERE e.kind='paid'),0) AS paid_minor,
      coalesce(sum(e.amount_minor) FILTER(WHERE e.kind='recovered'),0) AS recovered_minor
    FROM staff_acquisition.commission_statement_events e JOIN scope s ON s.id=e.staff_id
    WHERE e.effective_date>=p_period AND e.effective_date<end_day AND e.recorded_at<=now()
    GROUP BY e.staff_id,e.acquisition_type
  ), metrics AS MATERIALIZED (
    SELECT coalesce(a.staff_id,f.staff_id) AS staff_id,coalesce(a.acquisition_type,f.acquisition_type) AS acquisition_type,
      coalesce(a.referred,0) AS referred,coalesce(a.qualified,0) AS qualified,coalesce(a.unconfigured,0) AS unconfigured,
      coalesce(a.first_subscription_minor,0) AS first_subscription_minor,
      coalesce(f.earned_minor,0) AS earned_minor,coalesce(f.reversed_minor,0) AS reversed_minor,
      coalesce(f.paid_minor,0) AS paid_minor,coalesce(f.recovered_minor,0) AS recovered_minor
    FROM referral_stats a FULL JOIN financial_stats f USING(staff_id,acquisition_type)
  ), staff_rollup AS MATERIALIZED (
    SELECT s.id,s.staff_code,s.display_name,s.territory,s.status,
      coalesce(sum(m.referred),0) AS referred,coalesce(sum(m.qualified),0) AS qualified,coalesce(sum(m.unconfigured),0) AS unconfigured,
      coalesce(sum(m.first_subscription_minor),0) AS first_subscription_minor,coalesce(sum(m.earned_minor),0) AS earned_minor,
      coalesce(sum(m.reversed_minor),0) AS reversed_minor,coalesce(sum(m.paid_minor),0) AS paid_minor,coalesce(sum(m.recovered_minor),0) AS recovered_minor
    FROM scope s LEFT JOIN metrics m ON m.staff_id=s.id
    GROUP BY s.id,s.staff_code,s.display_name,s.territory,s.status
  ), category_rollup AS (
    SELECT t.acquisition_type,t.ordinal,r.threshold,
      coalesce(sum(m.referred),0) AS referred,coalesce(sum(m.qualified),0) AS qualified,coalesce(sum(m.unconfigured),0) AS unconfigured,
      coalesce(sum(m.first_subscription_minor),0) AS first_subscription_minor,coalesce(sum(m.earned_minor),0) AS earned_minor,
      coalesce(sum(m.reversed_minor),0) AS reversed_minor,coalesce(sum(m.paid_minor),0) AS paid_minor,coalesce(sum(m.recovered_minor),0) AS recovered_minor
    FROM types t LEFT JOIN rules r USING(acquisition_type) LEFT JOIN metrics m USING(acquisition_type)
    GROUP BY t.acquisition_type,t.ordinal,r.threshold
  ), staff_page AS (
    SELECT * FROM staff_rollup ORDER BY referred DESC,qualified DESC,staff_code,id
    LIMIT least(greatest(coalesce(p_limit,25),1),25) OFFSET greatest(coalesce(p_offset,0),0)
  )
  SELECT jsonb_build_object('period',p_period,'asOf',now(),'currency','KES',
    'summary',(SELECT jsonb_build_object('referred',coalesce(sum(referred),0),'qualified',coalesce(sum(qualified),0),
      'unconfigured',coalesce(sum(unconfigured),0),'firstSubscriptionMinor',coalesce(sum(first_subscription_minor),0)::text,
      'earnedMinor',coalesce(sum(earned_minor),0)::text,'reversedMinor',coalesce(sum(reversed_minor),0)::text,
      'paidMinor',coalesce(sum(paid_minor),0)::text,'recoveredMinor',coalesce(sum(recovered_minor),0)::text) FROM staff_rollup),
    'categories',(SELECT jsonb_agg(jsonb_build_object('acquisitionType',acquisition_type,'threshold',threshold,
      'referred',referred,'qualified',qualified,'unconfigured',unconfigured,'firstSubscriptionMinor',first_subscription_minor::text,
      'earnedMinor',earned_minor::text,'reversedMinor',reversed_minor::text,'paidMinor',paid_minor::text,'recoveredMinor',recovered_minor::text)
      ORDER BY ordinal) FROM category_rollup),
    'totalStaff',CASE WHEN p_staff_id IS NULL THEN (SELECT count(*) FROM staff_rollup) ELSE 0 END,
    'staff',CASE WHEN p_staff_id IS NULL THEN coalesce((SELECT jsonb_agg(jsonb_build_object(
      'id',id,'staffCode',staff_code,'displayName',display_name,'territory',territory,'status',status,
      'referred',referred,'qualified',qualified,'unconfigured',unconfigured,'firstSubscriptionMinor',first_subscription_minor::text,
      'earnedMinor',earned_minor::text,'reversedMinor',reversed_minor::text,'paidMinor',paid_minor::text,'recoveredMinor',recovered_minor::text)
      ORDER BY referred DESC,qualified DESC,staff_code,id) FROM staff_page),'[]'::jsonb) ELSE '[]'::jsonb END)
  INTO result;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION staff_acquisition.sales_performance(uuid,date,integer,integer) FROM PUBLIC,anon,authenticated,service_role;

-- Only verified Super Admins may request a different staff member or the team.
CREATE FUNCTION public.staff_admin_sales_performance(p_period date,p_staff_id uuid DEFAULT NULL,p_limit integer DEFAULT 25,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM staff_acquisition.require_staff_admin();
  RETURN staff_acquisition.sales_performance(p_staff_id,p_period,p_limit,p_offset);
END;
$$;
-- No client-supplied staff ID for self-service reporting.
CREATE FUNCTION public.get_my_staff_sales_performance(p_period date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE owner_id uuid;
BEGIN
  IF public.get_my_staff_workspace()->>'status' IS DISTINCT FROM 'ready'
  THEN RAISE EXCEPTION 'Verified staff session required' USING ERRCODE='42501'; END IF;
  SELECT id INTO owner_id FROM staff_acquisition.staff_directory WHERE auth_user_id=auth.uid() AND status='active';
  IF owner_id IS NULL THEN RAISE EXCEPTION 'Verified staff session required' USING ERRCODE='42501'; END IF;
  RETURN staff_acquisition.sales_performance(owner_id,p_period,1,0);
END;
$$;
REVOKE ALL ON FUNCTION public.staff_admin_sales_performance(date,uuid,integer,integer),public.get_my_staff_sales_performance(date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staff_admin_sales_performance(date,uuid,integer,integer),public.get_my_staff_sales_performance(date) TO authenticated;
