-- Staff payout destinations; encrypted in Vault, manual reconciliation only.
CREATE TABLE staff_acquisition.payout_profile_versions (
  id uuid PRIMARY KEY,staff_id uuid NOT NULL REFERENCES staff_acquisition.staff_directory(id) ON DELETE RESTRICT,
  method text NOT NULL CHECK(method IN ('bank','mpesa')),version integer NOT NULL CHECK(version>0),
  vault_secret_id uuid UNIQUE,last4 text,disabled boolean NOT NULL DEFAULT false,
  submitted_by uuid NOT NULL,submitted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(staff_id,method,version),
  CHECK((disabled AND vault_secret_id IS NULL AND last4 IS NULL) OR
    (NOT disabled AND vault_secret_id IS NOT NULL AND length(last4)=4))
);
CREATE INDEX staff_payout_profile_latest ON staff_acquisition.payout_profile_versions(staff_id,method,version DESC);
CREATE TABLE staff_acquisition.payout_profile_reviews (
  profile_id uuid PRIMARY KEY REFERENCES staff_acquisition.payout_profile_versions(id) ON DELETE RESTRICT,
  decision text NOT NULL CHECK(decision IN ('approved','rejected')),
  reviewer_user_id uuid NOT NULL,reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 3 AND 500),reviewed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE staff_acquisition.payout_profile_access (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),profile_id uuid NOT NULL REFERENCES staff_acquisition.payout_profile_versions(id) ON DELETE RESTRICT,
  attempt_id uuid REFERENCES staff_acquisition.payout_attempts(id) ON DELETE RESTRICT,
  actor_user_id uuid NOT NULL,purpose text NOT NULL CHECK(purpose IN ('profile_review','payout_reconciliation')),accessed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE staff_acquisition.payout_profile_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_acquisition.payout_profile_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_acquisition.payout_profile_access ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON staff_acquisition.payout_profile_versions,staff_acquisition.payout_profile_reviews,staff_acquisition.payout_profile_access FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE staff_acquisition.payout_attempts ADD COLUMN destination_profile_id uuid REFERENCES staff_acquisition.payout_profile_versions(id) ON DELETE RESTRICT;

CREATE FUNCTION staff_acquisition.require_own_staff_profile() RETURNS uuid
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE owner uuid;
BEGIN
  IF public.get_my_staff_workspace()->>'status' IS DISTINCT FROM 'ready'
    THEN RAISE EXCEPTION 'Verified staff session required' USING ERRCODE='42501'; END IF;
  SELECT id INTO owner FROM staff_acquisition.staff_directory WHERE auth_user_id=auth.uid() AND status='active';
  IF owner IS NULL THEN RAISE EXCEPTION 'Verified staff session required' USING ERRCODE='42501'; END IF;
  RETURN owner;
END;
$$;

-- No destination or beneficiary name in list responses; only status/version and last four.
CREATE FUNCTION staff_acquisition.payout_profile_metadata(p_staff_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',v.id,'method',v.method,'version',v.version,'last4',v.last4,
    'status',CASE WHEN v.disabled THEN 'disabled' ELSE coalesce(r.decision,'pending') END,
    'submittedAt',v.submitted_at,'reviewedAt',r.reviewed_at,'reviewReason',r.reason) ORDER BY v.method),'[]'::jsonb)
  FROM (SELECT DISTINCT ON (method) * FROM staff_acquisition.payout_profile_versions WHERE staff_id=p_staff_id ORDER BY method,version DESC) v
  LEFT JOIN staff_acquisition.payout_profile_reviews r ON r.profile_id=v.id
$$;

CREATE FUNCTION public.get_my_staff_payout_profiles() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE owner uuid:=staff_acquisition.require_own_staff_profile();
BEGIN
  RETURN staff_acquisition.payout_profile_metadata(owner);
END;
$$;

CREATE FUNCTION public.staff_submit_payout_profile(p_profile_id uuid,p_method text,p_expected_version integer,
  p_beneficiary text,p_bank text,p_account text,p_disable boolean,p_attested boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE owner uuid:=staff_acquisition.require_own_staff_profile(); previous staff_acquisition.payout_profile_versions;
  existing staff_acquisition.payout_profile_versions; clean_account text:=nullif(regexp_replace(btrim(p_account),'[ ()-]','','g'),'');
  clean_name text:=nullif(btrim(p_beneficiary),''); clean_bank text:=nullif(btrim(p_bank),''); details jsonb; saved jsonb; secret_id uuid;
BEGIN
  IF p_profile_id IS NULL OR p_method IS NULL OR p_method NOT IN ('bank','mpesa') OR p_expected_version IS NULL OR p_expected_version<0
    OR p_disable IS NULL OR p_attested IS DISTINCT FROM true
  THEN RAISE EXCEPTION 'Invalid payout destination request' USING ERRCODE='22023'; END IF;
  IF NOT p_disable THEN
    IF p_method='mpesa' THEN
      IF clean_account ~ '^0[17][0-9]{8}$' THEN clean_account:='+254'||right(clean_account,9);
      ELSIF clean_account ~ '^254[17][0-9]{8}$' THEN clean_account:='+'||clean_account; END IF;
      clean_bank:=NULL;
      IF clean_account IS NULL OR clean_account !~ '^[+]254[17][0-9]{8}$' THEN RAISE EXCEPTION 'Enter a Kenyan personal M-Pesa phone number' USING ERRCODE='22023'; END IF;
    ELSE
      clean_account:=upper(clean_account);
      IF clean_account IS NULL OR clean_account !~ '^[A-Z0-9]{5,30}$' OR clean_bank IS NULL OR length(clean_bank) NOT BETWEEN 2 AND 100
        THEN RAISE EXCEPTION 'Enter a bank name and account number' USING ERRCODE='22023'; END IF;
    END IF;
    IF clean_name IS NULL OR length(clean_name) NOT BETWEEN 2 AND 150 THEN RAISE EXCEPTION 'Enter the account holder name' USING ERRCODE='22023'; END IF;
    details:=jsonb_build_object('beneficiary',clean_name,'bank',clean_bank,'account',clean_account);
  ELSE details:=NULL; END IF;
  -- Same staff-directory lock as payout reservation. Prevent changing a destination mid-payout.
  PERFORM 1 FROM staff_acquisition.staff_directory WHERE id=owner AND status='active' AND auth_user_id=auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Staff access changed' USING ERRCODE='42501'; END IF;
  SELECT * INTO existing FROM staff_acquisition.payout_profile_versions WHERE id=p_profile_id;
  IF FOUND THEN
    IF existing.staff_id IS DISTINCT FROM owner OR existing.method<>p_method OR existing.disabled<>p_disable
      OR existing.version<>p_expected_version+1 THEN RAISE EXCEPTION 'Request already used; refresh profiles' USING ERRCODE='40001'; END IF;
    IF NOT p_disable THEN
      SELECT decrypted_secret::jsonb INTO saved FROM vault.decrypted_secrets WHERE id=existing.vault_secret_id;
      IF saved IS DISTINCT FROM details THEN RAISE EXCEPTION 'Request already used with different details' USING ERRCODE='40001'; END IF;
    END IF;
    RETURN existing.id;
  END IF;
  SELECT * INTO previous FROM staff_acquisition.payout_profile_versions WHERE staff_id=owner AND method=p_method ORDER BY version DESC LIMIT 1;
  IF coalesce(previous.version,0)<>p_expected_version THEN RAISE EXCEPTION 'Profile changed; refresh before editing' USING ERRCODE='40001'; END IF;
  IF p_disable AND (previous.id IS NULL OR previous.disabled) THEN RAISE EXCEPTION 'No active destination to disable' USING ERRCODE='22023'; END IF;
  IF EXISTS(SELECT FROM staff_acquisition.payout_attempts a LEFT JOIN staff_acquisition.payout_resolutions r ON r.attempt_id=a.id
    WHERE a.staff_id=owner AND a.method=p_method AND r.attempt_id IS NULL)
  THEN RAISE EXCEPTION 'Resolve the current manual payout before changing this destination' USING ERRCODE='22023'; END IF;
  IF NOT p_disable THEN
    secret_id:=vault.create_secret(details::text,'staff-payout-'||p_profile_id::text,'Encrypted staff manual payout destination');
  END IF;
  INSERT INTO staff_acquisition.payout_profile_versions(id,staff_id,method,version,vault_secret_id,last4,disabled,submitted_by)
    VALUES(p_profile_id,owner,p_method,p_expected_version+1,secret_id,CASE WHEN NOT p_disable THEN right(clean_account,4) END,p_disable,auth.uid());
  RETURN p_profile_id;
END;
$$;

-- Super Admin can inspect a selected staff member's masked profiles. Finance queue includes
-- only pending latest submissions for other staff; no list exposes full account details.
CREATE FUNCTION public.staff_payout_profiles_for_review(p_staff_id uuid DEFAULT NULL,p_limit integer DEFAULT 25,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid; result jsonb;
BEGIN
  IF p_staff_id IS NOT NULL THEN actor:=staff_acquisition.require_staff_admin();
  ELSE actor:=staff_acquisition.require_staff_payout_reviewer(); END IF;
  WITH latest AS MATERIALIZED (
    SELECT DISTINCT ON (v.staff_id,v.method) v.*,d.display_name,d.staff_code,d.auth_user_id,d.status AS staff_status
    FROM staff_acquisition.payout_profile_versions v JOIN staff_acquisition.staff_directory d ON d.id=v.staff_id
    WHERE (p_staff_id IS NULL OR v.staff_id=p_staff_id) ORDER BY v.staff_id,v.method,v.version DESC
  ), rows AS MATERIALIZED (
    SELECT l.*,CASE WHEN l.disabled THEN 'disabled' ELSE coalesce(r.decision,'pending') END AS status,r.reviewed_at,r.reason
    FROM latest l LEFT JOIN staff_acquisition.payout_profile_reviews r ON r.profile_id=l.id
    WHERE p_staff_id IS NOT NULL OR (r.profile_id IS NULL AND NOT l.disabled AND l.staff_status='active' AND l.auth_user_id IS DISTINCT FROM actor)
  ), page AS (
    SELECT * FROM rows ORDER BY submitted_at DESC,id
    LIMIT least(greatest(coalesce(p_limit,25),1),25) OFFSET greatest(coalesce(p_offset,0),0)
  )
  SELECT jsonb_build_object('total',(SELECT count(*) FROM rows),'staffStatus',(SELECT status FROM staff_acquisition.staff_directory WHERE id=p_staff_id),'profiles',coalesce((SELECT jsonb_agg(
    jsonb_build_object('id',id,'staffId',staff_id,'staffName',display_name,'staffCode',staff_code,'method',method,'version',version,
      'last4',last4,'status',status,'submittedAt',submitted_at,'reviewedAt',reviewed_at,'reviewReason',reason,
      'canReview',status='pending' AND staff_status='active' AND auth_user_id IS DISTINCT FROM actor)
    ORDER BY submitted_at DESC,id) FROM page),'[]'::jsonb)) INTO result;
  RETURN result;
END;
$$;

CREATE FUNCTION public.staff_reveal_pending_payout_profile(p_profile_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=staff_acquisition.require_staff_payout_reviewer(); v staff_acquisition.payout_profile_versions; owner uuid; details jsonb;
BEGIN
  SELECT * INTO v FROM staff_acquisition.payout_profile_versions WHERE id=p_profile_id;
  IF NOT FOUND OR v.disabled THEN RAISE EXCEPTION 'Pending profile unavailable' USING ERRCODE='42501'; END IF;
  SELECT auth_user_id INTO owner FROM staff_acquisition.staff_directory WHERE id=v.staff_id AND status='active' FOR SHARE;
  IF NOT FOUND OR owner IS NOT DISTINCT FROM actor OR EXISTS(SELECT FROM staff_acquisition.payout_profile_reviews WHERE profile_id=v.id)
    OR EXISTS(SELECT FROM staff_acquisition.payout_profile_versions newer WHERE newer.staff_id=v.staff_id AND newer.method=v.method AND newer.version>v.version)
  THEN RAISE EXCEPTION 'Only a current pending profile for another active staff member may be revealed' USING ERRCODE='42501'; END IF;
  SELECT decrypted_secret::jsonb INTO details FROM vault.decrypted_secrets WHERE id=v.vault_secret_id;
  IF details IS NULL THEN RAISE EXCEPTION 'Destination unavailable' USING ERRCODE='22023'; END IF;
  INSERT INTO staff_acquisition.payout_profile_access(profile_id,actor_user_id,purpose) VALUES(v.id,actor,'profile_review');
  RETURN details;
END;
$$;

CREATE FUNCTION public.staff_review_payout_profile(p_profile_id uuid,p_decision text,p_reason text,p_attested boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=staff_acquisition.require_staff_payout_reviewer(); v staff_acquisition.payout_profile_versions;
  owner uuid; prior staff_acquisition.payout_profile_reviews;
BEGIN
  IF p_decision IS NULL OR p_decision NOT IN ('approved','rejected') OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 3 AND 500
    OR (p_decision='approved' AND p_attested IS DISTINCT FROM true)
  THEN RAISE EXCEPTION 'Independent destination verification and reason required' USING ERRCODE='22023'; END IF;
  SELECT * INTO v FROM staff_acquisition.payout_profile_versions WHERE id=p_profile_id;
  IF NOT FOUND OR v.disabled THEN RAISE EXCEPTION 'Profile unavailable' USING ERRCODE='22023'; END IF;
  SELECT auth_user_id INTO owner FROM staff_acquisition.staff_directory WHERE id=v.staff_id AND status='active' FOR UPDATE;
  IF NOT FOUND OR owner IS NOT DISTINCT FROM actor THEN RAISE EXCEPTION 'Independent reviewer required' USING ERRCODE='42501'; END IF;
  IF EXISTS(SELECT FROM staff_acquisition.payout_profile_versions newer WHERE newer.staff_id=v.staff_id AND newer.method=v.method AND newer.version>v.version)
    THEN RAISE EXCEPTION 'Profile superseded; refresh review queue' USING ERRCODE='40001'; END IF;
  SELECT * INTO prior FROM staff_acquisition.payout_profile_reviews WHERE profile_id=v.id;
  IF FOUND THEN
    IF prior.reviewer_user_id=actor AND prior.decision=p_decision AND prior.reason=btrim(p_reason) THEN RETURN false; END IF;
    RAISE EXCEPTION 'Profile already reviewed' USING ERRCODE='40001';
  END IF;
  IF p_decision='approved' AND NOT EXISTS(SELECT FROM staff_acquisition.payout_profile_access WHERE profile_id=v.id AND actor_user_id=actor AND purpose='profile_review')
  THEN RAISE EXCEPTION 'Reveal and independently verify the destination before approving' USING ERRCODE='22023'; END IF;
  INSERT INTO staff_acquisition.payout_profile_reviews(profile_id,decision,reviewer_user_id,reason)
    VALUES(v.id,p_decision,actor,btrim(p_reason));
  RETURN true;
END;
$$;

-- Freeze the exact approved version when the existing manual reservation inserts an attempt.
-- Existing attempts are not backfilled. A former staff member with no approved destination
-- remains eligible for the existing independently authorized manual reconciliation process.
CREATE FUNCTION staff_acquisition.bind_payout_destination() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v staff_acquisition.payout_profile_versions; staff_status text;
BEGIN
  SELECT status INTO staff_status FROM staff_acquisition.staff_directory WHERE id=NEW.staff_id FOR UPDATE;
  SELECT * INTO v FROM staff_acquisition.payout_profile_versions WHERE staff_id=NEW.staff_id AND method=NEW.method ORDER BY version DESC LIMIT 1;
  IF v.id IS NOT NULL AND NOT v.disabled AND EXISTS(SELECT FROM staff_acquisition.payout_profile_reviews r WHERE r.profile_id=v.id AND r.decision='approved')
  THEN NEW.destination_profile_id:=v.id;
  ELSIF staff_status='deactivated' THEN NEW.destination_profile_id:=NULL;
  ELSE RAISE EXCEPTION 'Approved staff payout destination required for this payment method' USING ERRCODE='22023'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER staff_bind_payout_destination BEFORE INSERT ON staff_acquisition.payout_attempts
FOR EACH ROW EXECUTE FUNCTION staff_acquisition.bind_payout_destination();

CREATE FUNCTION public.staff_reveal_payout_destination(p_attempt_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=staff_acquisition.require_staff_payout_reviewer(); a staff_acquisition.payout_attempts; owner uuid; details jsonb;
BEGIN
  SELECT * INTO a FROM staff_acquisition.payout_attempts WHERE id=p_attempt_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payout unavailable' USING ERRCODE='42501'; END IF;
  SELECT auth_user_id INTO owner FROM staff_acquisition.staff_directory WHERE id=a.staff_id FOR SHARE;
  IF owner IS NOT DISTINCT FROM actor OR EXISTS(SELECT FROM staff_acquisition.payout_resolutions WHERE attempt_id=a.id)
  THEN RAISE EXCEPTION 'Only an unresolved payout for another staff member may reveal a destination' USING ERRCODE='42501'; END IF;
  IF a.destination_profile_id IS NULL THEN RETURN jsonb_build_object('legacy',true); END IF;
  SELECT s.decrypted_secret::jsonb INTO details FROM staff_acquisition.payout_profile_versions v JOIN vault.decrypted_secrets s ON s.id=v.vault_secret_id
    WHERE v.id=a.destination_profile_id AND v.staff_id=a.staff_id AND v.method=a.method;
  IF details IS NULL THEN RAISE EXCEPTION 'Frozen payout destination unavailable' USING ERRCODE='22023'; END IF;
  INSERT INTO staff_acquisition.payout_profile_access(profile_id,attempt_id,actor_user_id,purpose)
    VALUES(a.destination_profile_id,a.id,actor,'payout_reconciliation');
  RETURN details;
END;
$$;
REVOKE ALL ON FUNCTION staff_acquisition.require_own_staff_profile(),staff_acquisition.payout_profile_metadata(uuid),staff_acquisition.bind_payout_destination()
FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.get_my_staff_payout_profiles(),public.staff_submit_payout_profile(uuid,text,integer,text,text,text,boolean,boolean),
public.staff_payout_profiles_for_review(uuid,integer,integer),public.staff_reveal_pending_payout_profile(uuid),public.staff_review_payout_profile(uuid,text,text,boolean),
public.staff_reveal_payout_destination(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.get_my_staff_payout_profiles(),public.staff_submit_payout_profile(uuid,text,integer,text,text,text,boolean,boolean),
public.staff_payout_profiles_for_review(uuid,integer,integer),public.staff_reveal_pending_payout_profile(uuid),public.staff_review_payout_profile(uuid,text,text,boolean),
public.staff_reveal_payout_destination(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION staff_acquisition.payout_history(p_staff_id uuid, p_admin boolean, p_limit integer, p_offset integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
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
       (SELECT p.last4 FROM staff_acquisition.payout_profile_versions p WHERE p.id=a.destination_profile_id) AS destination_last4,
       (SELECT p.version FROM staff_acquisition.payout_profile_versions p WHERE p.id=a.destination_profile_id) AS destination_version,
       CASE WHEN a.destination_profile_id IS NOT NULL THEN 'bound' ELSE 'legacy' END AS destination_state,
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
$function$;

CREATE OR REPLACE FUNCTION public.staff_finance_authorize_commission_payout(p_attempt_id uuid, p_reason text, p_attested boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  IF a.destination_profile_id IS NOT NULL AND NOT EXISTS(SELECT FROM staff_acquisition.payout_profile_access x WHERE x.attempt_id=a.id AND x.profile_id=a.destination_profile_id AND x.actor_user_id=actor AND x.purpose='payout_reconciliation')
  THEN RAISE EXCEPTION 'Reveal and independently verify the frozen payout destination first' USING ERRCODE='22023'; END IF;
  INSERT INTO staff_acquisition.payout_authorizations(attempt_id,authorized_by,reason) VALUES(a.id,actor,btrim(p_reason));
  INSERT INTO staff_acquisition.admin_audit(actor_id,staff_id,action,detail) VALUES(actor,a.staff_id,'commission_payout_authorized',
    jsonb_build_object('attempt_id',a.id,'amount_minor',a.amount_minor,'prepared_by',a.created_by,'reason',btrim(p_reason)));
  RETURN true;
END;
$function$;
CREATE OR REPLACE FUNCTION public.staff_admin_resolve_commission_payout(p_attempt_id uuid, p_status text, p_reference text, p_paid_on date, p_evidence text, p_attested boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  IF p_status='paid' AND a.destination_profile_id IS NOT NULL AND NOT EXISTS(SELECT FROM staff_acquisition.payout_profile_access x WHERE x.attempt_id=a.id AND x.profile_id=a.destination_profile_id AND x.actor_user_id=actor AND x.purpose='payout_reconciliation')
  THEN RAISE EXCEPTION 'Reveal and reconcile the frozen payout destination first' USING ERRCODE='22023'; END IF;
  INSERT INTO staff_acquisition.payout_resolutions(attempt_id,status,reference,paid_on,evidence,resolved_by)
    VALUES(a.id,p_status,ref,p_paid_on,btrim(p_evidence),actor);
  INSERT INTO staff_acquisition.admin_audit(actor_id,staff_id,action,detail) VALUES(actor,a.staff_id,'commission_payout_'||p_status,
    jsonb_build_object('attempt_id',a.id,'amount_minor',a.amount_minor,'reference',ref,'paid_on',p_paid_on,'evidence',btrim(p_evidence)));
  RETURN true;
END;
$function$;
