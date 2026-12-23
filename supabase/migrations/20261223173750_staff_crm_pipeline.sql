-- Staging CRM. Private prospect/contact data; existing signup referral and commission ledgers remain authoritative.
CREATE TABLE staff_acquisition.crm_leads (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES staff_acquisition.staff_directory(id) ON DELETE RESTRICT,
  acquisition_type text NOT NULL CHECK(acquisition_type IN ('farmer','driver','vet','supplier')),
  name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 150),
  email text CHECK(email=lower(btrim(email)) AND length(email)<=254 AND email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'),
  phone text CHECK(phone ~ '^[+][1-9][0-9]{7,14}$'),
  territory text CHECK(length(territory)<=150),
  stage text NOT NULL DEFAULT 'new' CHECK(stage IN ('new','contacted','interested','lost')),
  follow_up_on date CHECK(follow_up_on IS NULL OR follow_up_on>=date '2000-01-01'),
  permission_recorded_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  CHECK(email IS NOT NULL OR phone IS NOT NULL)
);
CREATE UNIQUE INDEX crm_lead_email_type_uq ON staff_acquisition.crm_leads(acquisition_type,email) WHERE email IS NOT NULL;
CREATE UNIQUE INDEX crm_lead_phone_type_uq ON staff_acquisition.crm_leads(acquisition_type,phone) WHERE phone IS NOT NULL;
CREATE INDEX crm_lead_owner_followup ON staff_acquisition.crm_leads(owner_id,follow_up_on,updated_at DESC);
CREATE TABLE staff_acquisition.crm_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id uuid NOT NULL REFERENCES staff_acquisition.crm_leads(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL, kind text NOT NULL CHECK(kind IN ('created','updated','interaction','reassigned')),
  note text CHECK(length(note)<=500), detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX crm_event_lead_time ON staff_acquisition.crm_events(lead_id,created_at DESC,id);
-- Immutable signup association. If an Auth identity is later deleted, preserve the observed
-- subject/registration evidence without retaining its Auth identifier.
CREATE TABLE staff_acquisition.crm_signup_links (
  lead_id uuid PRIMARY KEY REFERENCES staff_acquisition.crm_leads(id) ON DELETE CASCADE,
  auth_user_id uuid UNIQUE REFERENCES staff_acquisition.signup_referrals(auth_user_id) ON DELETE SET NULL,
  referral_staff_id uuid NOT NULL REFERENCES staff_acquisition.staff_directory(id) ON DELETE RESTRICT,
  captured_at timestamptz NOT NULL,
  subject_id uuid, registered_at timestamptz,
  CHECK((subject_id IS NULL)=(registered_at IS NULL))
);
ALTER TABLE staff_acquisition.crm_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_acquisition.crm_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_acquisition.crm_signup_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON staff_acquisition.crm_leads,staff_acquisition.crm_events,staff_acquisition.crm_signup_links FROM PUBLIC,anon,authenticated,service_role;

-- Explicit admin path; ordinary staff use the existing validated MFA/day/session gate.
CREATE FUNCTION staff_acquisition.crm_actor(p_admin boolean) RETURNS uuid
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE caller staff_acquisition.staff_directory;
BEGIN
  IF p_admin IS TRUE THEN PERFORM staff_acquisition.require_staff_admin(); RETURN NULL; END IF;
  IF public.get_my_staff_workspace()->>'status' IS DISTINCT FROM 'ready'
  THEN RAISE EXCEPTION 'Verified staff session required' USING ERRCODE='42501'; END IF;
  SELECT * INTO caller FROM staff_acquisition.staff_directory WHERE auth_user_id=auth.uid() AND status='active';
  IF NOT FOUND OR caller.workspace_role NOT IN ('sales_agent','sales_manager','regional_manager')
  THEN RAISE EXCEPTION 'Sales workspace required' USING ERRCODE='42501'; END IF;
  RETURN caller.id;
END;
$$;
CREATE FUNCTION staff_acquisition.crm_scope(p_admin boolean) RETURNS TABLE(staff_id uuid)
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE caller uuid:=staff_acquisition.crm_actor(p_admin);
BEGIN
  IF p_admin IS TRUE THEN
    RETURN QUERY SELECT id FROM staff_acquisition.staff_directory WHERE workspace_role IN ('sales_agent','sales_manager','regional_manager');
  ELSE
    RETURN QUERY SELECT caller UNION SELECT t.staff_id FROM staff_acquisition.manager_team(caller) t;
  END IF;
END;
$$;
CREATE FUNCTION staff_acquisition.crm_can_assign(p_admin boolean,p_caller uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT p_admin IS TRUE OR EXISTS(SELECT FROM staff_acquisition.staff_directory WHERE id=p_caller AND status='active' AND workspace_role IN ('sales_manager','regional_manager'))
$$;
CREATE FUNCTION staff_acquisition.crm_valid_contact(p_name text,p_email text,p_phone text,p_territory text,p_follow_up date,p_note text) RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT coalesce(length(btrim(p_name)) BETWEEN 1 AND 150,false)
  AND (p_email IS NULL OR (length(p_email)<=254 AND p_email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'))
  AND (p_phone IS NULL OR p_phone ~ '^[+][1-9][0-9]{7,14}$')
  AND (p_email IS NOT NULL OR p_phone IS NOT NULL)
  AND length(coalesce(p_territory,''))<=150 AND length(coalesce(p_note,''))<=500
  AND (p_follow_up IS NULL OR p_follow_up BETWEEN date '2000-01-01' AND ((now() AT TIME ZONE 'Africa/Nairobi')::date+730))
$$;

-- Observe the already-established initial Auth referral. Exact email, category and current or
-- previous lead owner must match. This never creates/changes the signup referral or attribution.
CREATE FUNCTION staff_acquisition.crm_observe_signup_referral() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE matching_lead uuid;
BEGIN
  SELECT l.id INTO matching_lead FROM staff_acquisition.crm_leads l
    JOIN auth.users u ON u.id=NEW.auth_user_id AND lower(btrim(u.email))=l.email
    WHERE l.acquisition_type=NEW.acquisition_type AND l.created_at<=NEW.captured_at
      AND l.stage<>'lost'
      AND (l.owner_id=NEW.staff_id OR EXISTS(SELECT FROM staff_acquisition.crm_events e
        WHERE e.lead_id=l.id AND e.kind IN ('created','reassigned') AND e.detail->>'owner'=NEW.staff_id::text))
      AND NOT EXISTS(SELECT FROM staff_acquisition.crm_signup_links x WHERE x.lead_id=l.id)
    FOR SHARE OF l;
  IF FOUND THEN
    INSERT INTO staff_acquisition.crm_signup_links(lead_id,auth_user_id,referral_staff_id,captured_at)
    VALUES(matching_lead,NEW.auth_user_id,NEW.staff_id,NEW.captured_at) ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- Optional CRM tracking must not block a legitimate customer signup.
  RAISE WARNING 'CRM referral observation failed (%).',SQLSTATE;
  RETURN NEW;
END;
$$;
CREATE TRIGGER crm_observe_signup_referral AFTER INSERT ON staff_acquisition.signup_referrals
FOR EACH ROW EXECUTE FUNCTION staff_acquisition.crm_observe_signup_referral();
CREATE FUNCTION staff_acquisition.crm_observe_registration() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF OLD.consumed_subject_id IS NULL AND NEW.consumed_subject_id IS NOT NULL
    AND NEW.consumed_at IS NOT NULL AND NEW.excluded_at IS NULL
    AND EXISTS(SELECT FROM staff_acquisition.attributions a WHERE a.acquisition_type=NEW.acquisition_type
      AND a.subject_id=NEW.consumed_subject_id AND a.staff_id=NEW.staff_id AND a.referral_code=NEW.referral_code)
  THEN
    UPDATE staff_acquisition.crm_signup_links SET subject_id=NEW.consumed_subject_id,registered_at=NEW.consumed_at
      WHERE auth_user_id=NEW.auth_user_id AND referral_staff_id=NEW.staff_id AND subject_id IS NULL;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'CRM registration observation failed (%).',SQLSTATE;
  RETURN NEW;
END;
$$;
CREATE TRIGGER crm_observe_registration AFTER UPDATE OF consumed_subject_id ON staff_acquisition.signup_referrals
FOR EACH ROW EXECUTE FUNCTION staff_acquisition.crm_observe_registration();

CREATE FUNCTION public.staff_crm_assignable(p_admin boolean,p_search text DEFAULT '',p_limit integer DEFAULT 25,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
  WITH people AS MATERIALIZED (
    SELECT s.id,s.display_name,s.staff_code,s.territory FROM staff_acquisition.crm_scope(p_admin) x
    JOIN staff_acquisition.staff_directory s ON s.id=x.staff_id WHERE s.status='active'
      AND (coalesce(btrim(p_search),'')='' OR strpos(lower(s.display_name||' '||s.staff_code||' '||coalesce(s.territory,'')),lower(left(btrim(p_search),150)))>0)
  ), page AS (
    SELECT * FROM people ORDER BY display_name,staff_code,id
      LIMIT least(greatest(coalesce(p_limit,25),1),25) OFFSET greatest(coalesce(p_offset,0),0)
  )
  SELECT jsonb_build_object('total',(SELECT count(*) FROM people),'staff',coalesce((SELECT jsonb_agg(
    jsonb_build_object('id',id,'name',display_name,'staffCode',staff_code,'territory',territory)
    ORDER BY display_name,staff_code,id) FROM page),'[]'::jsonb)) INTO result;
  RETURN result;
END;
$$;

CREATE FUNCTION public.staff_crm_create(p_admin boolean,p_lead_id uuid,p_owner_id uuid,p_acquisition_type text,
  p_name text,p_email text,p_phone text,p_territory text,p_follow_up_on date,p_note text,p_permission boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE caller uuid:=staff_acquisition.crm_actor(p_admin); owner uuid:=coalesce(p_owner_id,caller);
  email_clean text:=nullif(lower(btrim(p_email)),''); phone_clean text:=nullif(regexp_replace(btrim(p_phone),'[ ()-]','','g'),'');
  territory_clean text:=nullif(btrim(p_territory),''); note_clean text:=nullif(btrim(p_note),'');
  existing staff_acquisition.crm_leads;
BEGIN
  IF p_lead_id IS NULL OR p_acquisition_type IS NULL OR p_acquisition_type NOT IN ('farmer','driver','vet','supplier') OR p_permission IS DISTINCT FROM true
    OR NOT staff_acquisition.crm_valid_contact(p_name,email_clean,phone_clean,territory_clean,p_follow_up_on,note_clean)
  THEN RAISE EXCEPTION 'Valid contact, role, permission and follow-up required' USING ERRCODE='22023'; END IF;
  IF NOT EXISTS(SELECT FROM staff_acquisition.crm_scope(p_admin) x JOIN staff_acquisition.staff_directory s ON s.id=x.staff_id WHERE s.id=owner AND s.status='active')
  THEN RAISE EXCEPTION 'Owner outside your sales workspace' USING ERRCODE='42501'; END IF;
  INSERT INTO staff_acquisition.crm_leads(id,owner_id,acquisition_type,name,email,phone,territory,follow_up_on,created_by)
    VALUES(p_lead_id,owner,p_acquisition_type,btrim(p_name),email_clean,phone_clean,territory_clean,p_follow_up_on,auth.uid())
    ON CONFLICT(id) DO NOTHING;
  IF NOT FOUND THEN
    SELECT * INTO existing FROM staff_acquisition.crm_leads WHERE id=p_lead_id AND created_by=auth.uid() AND owner_id=owner;
    IF NOT FOUND OR existing.acquisition_type IS DISTINCT FROM p_acquisition_type
      OR existing.name IS DISTINCT FROM btrim(p_name) OR existing.email IS DISTINCT FROM email_clean
      OR existing.phone IS DISTINCT FROM phone_clean OR existing.territory IS DISTINCT FROM territory_clean
      OR existing.follow_up_on IS DISTINCT FROM p_follow_up_on
    THEN RAISE EXCEPTION 'Lead request already used; refresh the pipeline' USING ERRCODE='40001'; END IF;
    RETURN p_lead_id;
  END IF;
  INSERT INTO staff_acquisition.crm_events(lead_id,actor_id,kind,note,detail)
    VALUES(p_lead_id,auth.uid(),'created',note_clean,jsonb_build_object('owner',owner,'stage','new','followUp',p_follow_up_on));
  RETURN p_lead_id;
END;
$$;

CREATE FUNCTION public.staff_crm_update(p_admin boolean,p_lead_id uuid,p_expected_version integer,
  p_name text,p_email text,p_phone text,p_territory text,p_stage text,p_follow_up_on date,p_note text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE caller uuid:=staff_acquisition.crm_actor(p_admin); lead staff_acquisition.crm_leads;
  email_clean text:=nullif(lower(btrim(p_email)),''); phone_clean text:=nullif(regexp_replace(btrim(p_phone),'[ ()-]','','g'),'');
  territory_clean text:=nullif(btrim(p_territory),''); note_clean text:=nullif(btrim(p_note),''); next_stage text;
  linked boolean; registered boolean; changed boolean;
BEGIN
  SELECT l.* INTO lead FROM staff_acquisition.crm_leads l JOIN staff_acquisition.crm_scope(p_admin) x ON x.staff_id=l.owner_id
    WHERE l.id=p_lead_id FOR UPDATE OF l;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lead not available in your sales workspace' USING ERRCODE='42501'; END IF;
  IF p_expected_version IS DISTINCT FROM lead.version THEN RAISE EXCEPTION 'Lead changed; refresh before editing' USING ERRCODE='40001'; END IF;
  next_stage:=coalesce(p_stage,lead.stage);
  IF next_stage NOT IN ('new','contacted','interested','lost')
    OR NOT staff_acquisition.crm_valid_contact(p_name,email_clean,phone_clean,territory_clean,p_follow_up_on,note_clean)
  THEN RAISE EXCEPTION 'Invalid contact, manual stage or follow-up' USING ERRCODE='22023'; END IF;
  SELECT EXISTS(SELECT FROM staff_acquisition.crm_signup_links WHERE lead_id=lead.id),
    EXISTS(SELECT FROM staff_acquisition.crm_signup_links WHERE lead_id=lead.id AND subject_id IS NOT NULL) INTO linked,registered;
  IF (linked AND email_clean IS DISTINCT FROM lead.email) OR (registered AND next_stage IS DISTINCT FROM lead.stage)
  THEN RAISE EXCEPTION 'Registration evidence locks the match email and pipeline stage' USING ERRCODE='22023'; END IF;
  changed:=lead.name IS DISTINCT FROM btrim(p_name) OR lead.email IS DISTINCT FROM email_clean OR lead.phone IS DISTINCT FROM phone_clean
    OR lead.territory IS DISTINCT FROM territory_clean OR lead.stage IS DISTINCT FROM next_stage OR lead.follow_up_on IS DISTINCT FROM p_follow_up_on;
  IF NOT changed AND note_clean IS NULL THEN RETURN lead.version; END IF;
  UPDATE staff_acquisition.crm_leads SET name=btrim(p_name),email=email_clean,phone=phone_clean,territory=territory_clean,
    stage=next_stage,follow_up_on=p_follow_up_on,version=version+1,updated_at=now() WHERE id=lead.id;
  INSERT INTO staff_acquisition.crm_events(lead_id,actor_id,kind,note,detail) VALUES(lead.id,auth.uid(),
    CASE WHEN changed THEN 'updated' ELSE 'interaction' END,note_clean,
    jsonb_build_object('previousStage',lead.stage,'stage',next_stage,'previousFollowUp',lead.follow_up_on,'followUp',p_follow_up_on));
  RETURN lead.version+1;
END;
$$;

CREATE FUNCTION public.staff_crm_assign(p_admin boolean,p_lead_id uuid,p_expected_version integer,p_owner_id uuid,p_reason text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE caller uuid:=staff_acquisition.crm_actor(p_admin); lead staff_acquisition.crm_leads;
BEGIN
  IF NOT staff_acquisition.crm_can_assign(p_admin,caller)
  THEN RAISE EXCEPTION 'Manager or Super Admin access required' USING ERRCODE='42501'; END IF;
  IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 3 AND 500 THEN RAISE EXCEPTION 'Reassignment reason required' USING ERRCODE='22023'; END IF;
  SELECT l.* INTO lead FROM staff_acquisition.crm_leads l JOIN staff_acquisition.crm_scope(p_admin) x ON x.staff_id=l.owner_id
    WHERE l.id=p_lead_id FOR UPDATE OF l;
  IF NOT FOUND OR NOT EXISTS(SELECT FROM staff_acquisition.crm_scope(p_admin) x JOIN staff_acquisition.staff_directory s ON s.id=x.staff_id
    WHERE s.id=p_owner_id AND s.status='active')
  THEN RAISE EXCEPTION 'Lead or new owner outside your sales workspace' USING ERRCODE='42501'; END IF;
  IF p_expected_version IS DISTINCT FROM lead.version THEN RAISE EXCEPTION 'Lead changed; refresh before assigning' USING ERRCODE='40001'; END IF;
  IF lead.owner_id=p_owner_id THEN RETURN lead.version; END IF;
  UPDATE staff_acquisition.crm_leads SET owner_id=p_owner_id,version=version+1,updated_at=now() WHERE id=lead.id;
  INSERT INTO staff_acquisition.crm_events(lead_id,actor_id,kind,note,detail)
    VALUES(lead.id,auth.uid(),'reassigned',btrim(p_reason),jsonb_build_object('previousOwner',lead.owner_id,'owner',p_owner_id));
  RETURN lead.version+1;
END;
$$;

CREATE FUNCTION public.staff_crm_history(p_admin boolean,p_lead_id uuid,p_limit integer DEFAULT 25,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
  IF NOT EXISTS(SELECT FROM staff_acquisition.crm_leads l JOIN staff_acquisition.crm_scope(p_admin) x ON x.staff_id=l.owner_id WHERE l.id=p_lead_id)
  THEN RAISE EXCEPTION 'Lead not available in your sales workspace' USING ERRCODE='42501'; END IF;
  WITH page AS (
    SELECT e.id,e.kind,e.note,e.detail,e.created_at,s.display_name,
      CASE WHEN e.kind='reassigned' THEN (SELECT display_name FROM staff_acquisition.staff_directory WHERE id::text=e.detail->>'owner') END AS new_owner
    FROM staff_acquisition.crm_events e LEFT JOIN staff_acquisition.staff_directory s ON s.auth_user_id=e.actor_id
    WHERE e.lead_id=p_lead_id ORDER BY e.created_at DESC,e.id DESC
    LIMIT least(greatest(coalesce(p_limit,25),1),25) OFFSET greatest(coalesce(p_offset,0),0)
  )
  SELECT jsonb_build_object('total',(SELECT count(*) FROM staff_acquisition.crm_events WHERE lead_id=p_lead_id),
    'events',coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'kind',kind,'note',note,'actor',coalesce(display_name,'Super Admin'),
    'createdAt',created_at,'stage',detail->>'stage','followUp',detail->>'followUp','newOwner',new_owner)
    ORDER BY created_at DESC,id DESC) FROM page),'[]'::jsonb)) INTO result;
  RETURN result;
END;
$$;

CREATE FUNCTION public.staff_crm_list(p_admin boolean,p_stage text DEFAULT NULL,p_acquisition_type text DEFAULT NULL,
  p_search text DEFAULT '',p_due_only boolean DEFAULT false,p_limit integer DEFAULT 25,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE caller uuid:=staff_acquisition.crm_actor(p_admin); today date:=(now() AT TIME ZONE 'Africa/Nairobi')::date; result jsonb;
BEGIN
  IF (p_stage IS NOT NULL AND p_stage NOT IN ('new','contacted','interested','registered','qualified','lost'))
    OR (p_acquisition_type IS NOT NULL AND p_acquisition_type NOT IN ('farmer','driver','vet','supplier'))
  THEN RAISE EXCEPTION 'Invalid CRM filter' USING ERRCODE='22023'; END IF;
  WITH own_scope AS MATERIALIZED (
    SELECT staff_id FROM staff_acquisition.crm_scope(p_admin)
  ), rules AS MATERIALIZED (
    SELECT DISTINCT ON (acquisition_type) acquisition_type,threshold FROM staff_acquisition.rule_versions
    WHERE approval_state='draft' ORDER BY acquisition_type,version DESC
  ), records AS MATERIALIZED (
    SELECT l.*,s.display_name AS owner_name,s.status AS owner_status,
      r.code AS ref_code,x.lead_id IS NOT NULL AS match_captured,x.registered_at,
      CASE WHEN x.registered_at IS NOT NULL THEN CASE WHEN q.progress>=v.threshold THEN 'qualified' ELSE 'registered' END ELSE l.stage END AS actual_stage
    FROM staff_acquisition.crm_leads l JOIN own_scope o ON o.staff_id=l.owner_id
    JOIN staff_acquisition.staff_directory s ON s.id=l.owner_id
    LEFT JOIN staff_acquisition.referral_codes r ON r.staff_id=s.id AND r.revoked_at IS NULL AND s.status='active'
    LEFT JOIN staff_acquisition.crm_signup_links x ON x.lead_id=l.id
    LEFT JOIN rules v ON v.acquisition_type=l.acquisition_type
    LEFT JOIN LATERAL (
      SELECT count(*) progress FROM staff_acquisition.qualified_activity a WHERE x.subject_id IS NOT NULL
      AND a.staff_id=x.referral_staff_id AND a.acquisition_type=l.acquisition_type AND a.subject_id=x.subject_id AND a.event_at<=now()
    ) q ON true
  ), filtered AS MATERIALIZED (
    SELECT * FROM records WHERE (p_stage IS NULL OR actual_stage=p_stage)
      AND (p_acquisition_type IS NULL OR acquisition_type=p_acquisition_type)
      AND (coalesce(btrim(p_search),'')='' OR strpos(lower(name||' '||coalesce(email,'')||' '||coalesce(phone,'')||' '||owner_name||' '||coalesce(territory,'')),lower(left(btrim(p_search),150)))>0)
      AND (p_due_only IS NOT TRUE OR (follow_up_on<=today AND actual_stage NOT IN ('lost','qualified')))
  ), page AS (
    SELECT * FROM filtered ORDER BY (follow_up_on<=today AND actual_stage NOT IN ('lost','qualified')) DESC NULLS LAST,follow_up_on ASC NULLS LAST,updated_at DESC,id
      LIMIT least(greatest(coalesce(p_limit,25),1),25) OFFSET greatest(coalesce(p_offset,0),0)
  )
  SELECT jsonb_build_object('asOf',now(),'today',today,'canAssign',staff_acquisition.crm_can_assign(p_admin,caller),
    'summary',(SELECT jsonb_build_object('total',count(*),'new',count(*) FILTER(WHERE actual_stage='new'),
      'contacted',count(*) FILTER(WHERE actual_stage='contacted'),'interested',count(*) FILTER(WHERE actual_stage='interested'),
      'registered',count(*) FILTER(WHERE actual_stage='registered'),'qualified',count(*) FILTER(WHERE actual_stage='qualified'),
      'lost',count(*) FILTER(WHERE actual_stage='lost'),'due',count(*) FILTER(WHERE follow_up_on<=today AND actual_stage NOT IN ('lost','qualified'))) FROM records),
    'total',(SELECT count(*) FROM filtered),
    'leads',coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'name',name,'email',email,'phone',phone,'territory',territory,
      'ownerId',owner_id,'ownerName',owner_name,'ownerStatus',owner_status,'acquisitionType',acquisition_type,'stage',actual_stage,
      'manualStage',stage,'followUpOn',follow_up_on,'version',version,'matchCaptured',match_captured,'registeredAt',registered_at,
      'referralCode',ref_code,'updatedAt',updated_at) ORDER BY (follow_up_on<=today AND actual_stage NOT IN ('lost','qualified')) DESC NULLS LAST,follow_up_on ASC NULLS LAST,updated_at DESC,id) FROM page),'[]'::jsonb)) INTO result;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION staff_acquisition.crm_actor(boolean),staff_acquisition.crm_scope(boolean),staff_acquisition.crm_can_assign(boolean,uuid),
  staff_acquisition.crm_valid_contact(text,text,text,text,date,text),staff_acquisition.crm_observe_signup_referral(),staff_acquisition.crm_observe_registration()
FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.staff_crm_assignable(boolean,text,integer,integer),
  public.staff_crm_create(boolean,uuid,uuid,text,text,text,text,text,date,text,boolean),
  public.staff_crm_update(boolean,uuid,integer,text,text,text,text,text,date,text),
  public.staff_crm_assign(boolean,uuid,integer,uuid,text),public.staff_crm_history(boolean,uuid,integer,integer),
  public.staff_crm_list(boolean,text,text,text,boolean,integer,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staff_crm_assignable(boolean,text,integer,integer),
  public.staff_crm_create(boolean,uuid,uuid,text,text,text,text,text,date,text,boolean),
  public.staff_crm_update(boolean,uuid,integer,text,text,text,text,text,date,text),
  public.staff_crm_assign(boolean,uuid,integer,uuid,text),public.staff_crm_history(boolean,uuid,integer,integer),
  public.staff_crm_list(boolean,text,text,text,boolean,integer,integer) TO authenticated;
