-- Issue #216: recoverable pending invitations, draft commission rule management.
-- Invitation verification remains hash-based; only pending codes are recoverable.
CREATE EXTENSION IF NOT EXISTS supabase_vault WITH SCHEMA vault;
ALTER TABLE staff_acquisition.invitations ADD COLUMN vault_secret_id uuid UNIQUE;
ALTER TABLE staff_acquisition.admin_audit DROP CONSTRAINT admin_audit_action_check;
ALTER TABLE staff_acquisition.admin_audit ADD CONSTRAINT admin_audit_action_check
  CHECK (action IN ('provision','deactivate','identity_removed','cutoff_changed','invite','activate',
    'invitation_revealed','invitation_replaced','commission_rule_created'));

CREATE OR REPLACE FUNCTION public.staff_admin_invite(p_email text,p_name text,p_role text,p_employment text,p_territory text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=staff_acquisition.require_staff_admin();
  target_email text:=lower(btrim(p_email));
  staff uuid:=gen_random_uuid(); suffix text:=upper(replace(staff::text,'-',''));
  token text:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
  expiry timestamptz:=now()+interval '72 hours';
BEGIN
  IF p_role IS NULL OR p_role NOT IN ('sales_agent','sales_manager','regional_manager','finance','operations','support')
    OR p_employment IS NULL OR p_employment NOT IN ('permanent','contract','commission_only')
    OR p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 150
    OR target_email IS NULL OR length(target_email) NOT BETWEEN 3 AND 254
    OR target_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    OR length(coalesce(p_territory,''))>150
  THEN RAISE EXCEPTION 'Invalid staff details' USING ERRCODE='22023'; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(target_email,216));
  IF EXISTS(SELECT FROM auth.users u WHERE lower(u.email)=target_email
    AND (u.id=actor OR EXISTS(SELECT FROM public.platform_users p WHERE p.user_id=u.id)
      OR EXISTS(SELECT FROM staff_acquisition.staff_directory s WHERE s.auth_user_id=u.id)))
  THEN RAISE EXCEPTION 'Account is not eligible for invitation' USING ERRCODE='22023'; END IF;
  INSERT INTO staff_acquisition.staff_directory(id,staff_code,display_name,workspace_role,employment_type,territory,status)
    VALUES(staff,'DQ-'||left(suffix,24),btrim(p_name),p_role,p_employment,nullif(btrim(p_territory),''),'invited');
  INSERT INTO staff_acquisition.invitations(staff_id,email,token_hash,expires_at,vault_secret_id)
    VALUES(staff,target_email,pg_catalog.sha256(pg_catalog.convert_to(token,'UTF8')),expiry,
      vault.create_secret(token,'staff_invitation_'||staff::text,'Pending staff invitation'));
  INSERT INTO staff_acquisition.admin_audit(actor_id,staff_id,action) VALUES(actor,staff,'invite');
  RETURN jsonb_build_object('staff_id',staff,'code',token,'expires_at',expiry);
END;
$$;


-- Keep directory responses free of raw codes. Retrieval is explicit and audited.
CREATE OR REPLACE FUNCTION public.staff_admin_directory(p_limit integer DEFAULT 100, p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM staff_acquisition.require_staff_admin();
  RETURN jsonb_build_object('cutoff',(SELECT cutoff_nairobi FROM staff_acquisition.session_settings WHERE id),
    'total',(SELECT count(*) FROM staff_acquisition.staff_directory),
    'staff',coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.created_at DESC,t.id) FROM (
      SELECT s.id,s.staff_code,s.display_name,s.workspace_role,s.employment_type,s.territory,
        s.manager_id,s.status,s.created_at,s.deactivated_at,r.code AS referral_code,r.revoked_at,
        coalesce(u.email,i.email) AS email,i.expires_at AS invitation_expires_at,
        (i.vault_secret_id IS NOT NULL) AS invitation_retrievable
      FROM staff_acquisition.staff_directory s
      LEFT JOIN staff_acquisition.referral_codes r ON r.staff_id=s.id
      LEFT JOIN auth.users u ON u.id=s.auth_user_id
      LEFT JOIN staff_acquisition.invitations i ON i.staff_id=s.id
      ORDER BY s.created_at DESC,s.id
      LIMIT least(greatest(coalesce(p_limit,100),1),100) OFFSET greatest(coalesce(p_offset,0),0)
    ) t),'[]'::jsonb));
END;
$$;


CREATE FUNCTION public.staff_admin_reveal_invitation(p_staff_id uuid,p_replace_legacy boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=staff_acquisition.require_staff_admin(); i staff_acquisition.invitations; token text; secret_id uuid;
BEGIN
  -- Match activation/deactivation lock order so a concurrent claim cannot expose an already consumed token.
  PERFORM 1 FROM staff_acquisition.staff_directory WHERE id=p_staff_id AND status='invited' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','unavailable'); END IF;
  SELECT * INTO i FROM staff_acquisition.invitations WHERE staff_id=p_staff_id FOR UPDATE;
  IF NOT FOUND OR i.expires_at<=now() OR i.consumed_at IS NOT NULL OR i.revoked_at IS NOT NULL THEN
    RETURN jsonb_build_object('status','unavailable');
  END IF;
  IF i.vault_secret_id IS NULL THEN
    IF p_replace_legacy IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','legacy'); END IF;
    token:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
    secret_id:=vault.create_secret(token,'staff_invitation_'||p_staff_id::text,'Pending staff invitation');
    UPDATE staff_acquisition.invitations SET token_hash=pg_catalog.sha256(pg_catalog.convert_to(token,'UTF8')),vault_secret_id=secret_id WHERE staff_id=p_staff_id;
    INSERT INTO staff_acquisition.admin_audit(actor_id,staff_id,action) VALUES(actor,p_staff_id,'invitation_replaced');
  ELSE
    -- Never rotate a modern code silently. Confirm the vault record matches the stored hash.
    SELECT decrypted_secret INTO token FROM vault.decrypted_secrets WHERE id=i.vault_secret_id AND name='staff_invitation_'||p_staff_id::text;
    IF token IS NULL OR pg_catalog.sha256(pg_catalog.convert_to(token,'UTF8')) IS DISTINCT FROM i.token_hash THEN
      RETURN jsonb_build_object('status','unavailable');
    END IF;
    INSERT INTO staff_acquisition.admin_audit(actor_id,staff_id,action) VALUES(actor,p_staff_id,'invitation_revealed');
  END IF;
  RETURN jsonb_build_object('status','ready','code',token,'email',i.email,'expires_at',i.expires_at);
END;
$$;
REVOKE ALL ON FUNCTION public.staff_admin_reveal_invitation(uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staff_admin_reveal_invitation(uuid,boolean) TO authenticated;

CREATE FUNCTION staff_acquisition.erase_terminal_invitation_secret() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NEW.vault_secret_id IS NOT NULL AND (NEW.consumed_at IS NOT NULL OR NEW.revoked_at IS NOT NULL) THEN
    DELETE FROM vault.secrets WHERE id=NEW.vault_secret_id AND name='staff_invitation_'||NEW.staff_id::text;
    NEW.vault_secret_id:=NULL;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION staff_acquisition.erase_terminal_invitation_secret() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER erase_terminal_invitation_secret BEFORE UPDATE ON staff_acquisition.invitations
  FOR EACH ROW EXECUTE FUNCTION staff_acquisition.erase_terminal_invitation_secret();

-- Draft rule versions are append-only through this API. Published/earned/payout states remain disabled.
CREATE FUNCTION public.staff_admin_commission_rules()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM staff_acquisition.require_staff_admin();
  RETURN coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.acquisition_type,t.version DESC)
    FROM (SELECT * FROM (SELECT r.id,r.acquisition_type,r.version,r.qualifying_event,r.threshold,r.rate_bps,r.fixed_minor,
      r.created_at,r.approval_state,r.activation_share_bps,row_number() OVER(PARTITION BY r.acquisition_type ORDER BY r.version DESC) AS recency
      FROM staff_acquisition.rule_versions r) v WHERE recency<=10) t),'[]'::jsonb);
END;
$$;

CREATE FUNCTION public.staff_admin_create_commission_rule(p_type text,p_expected_version integer,p_threshold integer,
  p_rate_bps integer,p_fixed_minor bigint,p_reason text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=staff_acquisition.require_staff_admin(); old staff_acquisition.rule_versions; new_id uuid; next_version integer;
BEGIN
  IF p_type IS NULL OR p_type NOT IN ('farmer','driver','vet','supplier') OR p_expected_version IS NULL
    OR p_threshold IS NULL OR p_threshold NOT BETWEEN 1 AND 1000
    OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 3 AND 500
    OR (p_type='farmer' AND (p_threshold<>1 OR p_rate_bps IS NULL OR p_rate_bps NOT BETWEEN 1 AND 10000 OR p_fixed_minor IS NOT NULL))
    OR (p_type<>'farmer' AND (p_rate_bps IS NOT NULL OR p_fixed_minor IS NULL OR p_fixed_minor NOT BETWEEN 1 AND 100000000))
  THEN RAISE EXCEPTION 'Invalid commission draft' USING ERRCODE='22023'; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('staff_commission_'||p_type,216));
  SELECT * INTO old FROM staff_acquisition.rule_versions WHERE acquisition_type=p_type ORDER BY version DESC LIMIT 1;
  IF NOT FOUND OR old.version<>p_expected_version THEN RAISE EXCEPTION 'Commission rule changed; reload' USING ERRCODE='40001'; END IF;
  IF old.threshold=p_threshold AND old.rate_bps IS NOT DISTINCT FROM p_rate_bps AND old.fixed_minor IS NOT DISTINCT FROM p_fixed_minor
  THEN RAISE EXCEPTION 'No rule changes' USING ERRCODE='22023'; END IF;
  next_version:=old.version+1;
  INSERT INTO staff_acquisition.rule_versions(acquisition_type,version,qualifying_event,threshold,rate_bps,fixed_minor)
    VALUES(p_type,next_version,old.qualifying_event,p_threshold,p_rate_bps,p_fixed_minor) RETURNING id INTO new_id;
  INSERT INTO staff_acquisition.admin_audit(actor_id,action,detail) VALUES(actor,'commission_rule_created',
    jsonb_build_object('type',p_type,'old_rule_id',old.id,'new_rule_id',new_id,'version',next_version,'reason',btrim(p_reason)));
  RETURN next_version;
END;
$$;
REVOKE ALL ON FUNCTION public.staff_admin_commission_rules(),public.staff_admin_create_commission_rule(text,integer,integer,integer,bigint,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staff_admin_commission_rules(),public.staff_admin_create_commission_rule(text,integer,integer,integer,bigint,text) TO authenticated;
