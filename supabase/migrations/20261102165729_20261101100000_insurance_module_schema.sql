/*
# Livestock insurance module — final (fix: admin_insurance_overview column count)
All tables, policies, functions, storage. The overview function now returns 9 columns
matching its declared return type.
*/

CREATE TABLE IF NOT EXISTS public.insurance_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  modela_product_id text NOT NULL UNIQUE,
  name text NOT NULL, description text DEFAULT '',
  cover_options jsonb NOT NULL DEFAULT '[]'::jsonb,
  required_fields jsonb NOT NULL DEFAULT '[]'::jsonb,
  required_documents jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  raw jsonb NOT NULL DEFAULT '{}'::jsonb,
  cached_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.insurance_products ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "insurance_products_select" ON public.insurance_products;
CREATE POLICY "insurance_products_select" ON public.insurance_products FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "insurance_products_insert" ON public.insurance_products;
CREATE POLICY "insurance_products_insert" ON public.insurance_products FOR INSERT TO authenticated WITH CHECK (false);
DROP POLICY IF EXISTS "insurance_products_update" ON public.insurance_products;
CREATE POLICY "insurance_products_update" ON public.insurance_products FOR UPDATE TO authenticated USING (false) WITH CHECK (false);
DROP POLICY IF EXISTS "insurance_products_delete" ON public.insurance_products;
CREATE POLICY "insurance_products_delete" ON public.insurance_products FOR DELETE TO authenticated USING (false);
GRANT SELECT ON public.insurance_products TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.insurance_products FROM authenticated, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.insurance_products TO service_role;

CREATE TABLE IF NOT EXISTS public.insurance_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  product_id uuid REFERENCES public.insurance_products(id) ON DELETE SET NULL,
  modela_product_id text,
  application_reference text NOT NULL UNIQUE,
  modela_order_id text,
  idempotency_key text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'DRAFT',
  modela_status text,
  proposer jsonb NOT NULL DEFAULT '{}'::jsonb,
  farm_details jsonb NOT NULL DEFAULT '{}'::jsonb,
  veterinary jsonb NOT NULL DEFAULT '{}'::jsonb,
  risk_history jsonb NOT NULL DEFAULT '{}'::jsonb,
  cover jsonb NOT NULL DEFAULT '{}'::jsonb,
  declarations jsonb NOT NULL DEFAULT '{}'::jsonb,
  additional_info_requested jsonb,
  submitted_at timestamptz, quote_requested_at timestamptz,
  quote_accepted_at timestamptz, payment_initiated_at timestamptz,
  payment_confirmed_at timestamptz, policy_issued_at timestamptz,
  policy_number text, policy_start_date date, policy_end_date date,
  policy_document_url text, modela_response jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT insurance_applications_status_check CHECK (status IN (
    'DRAFT','SUBMITTED','UNDERWRITING','ADDITIONAL_INFO_REQUIRED',
    'QUOTATION_AVAILABLE','AWAITING_ACCEPTANCE','PAYMENT_INITIATED',
    'PAYMENT_CONFIRMED','SETTLEMENT_PENDING','POLICY_ISSUANCE_PENDING',
    'POLICY_ISSUED','ACTIVE','EXPIRED','CANCELLED'
  ))
);
CREATE INDEX IF NOT EXISTS idx_insurance_applications_farm ON public.insurance_applications (farm_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_insurance_applications_status ON public.insurance_applications (status);
CREATE INDEX IF NOT EXISTS idx_insurance_applications_modela_order ON public.insurance_applications (modela_order_id) WHERE modela_order_id IS NOT NULL;
ALTER TABLE public.insurance_applications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "insurance_applications_select" ON public.insurance_applications;
CREATE POLICY "insurance_applications_select" ON public.insurance_applications FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.farms f WHERE f.id = insurance_applications.farm_id AND f.user_id = auth.uid()) OR is_platform_admin());
DROP POLICY IF EXISTS "insurance_applications_insert" ON public.insurance_applications;
CREATE POLICY "insurance_applications_insert" ON public.insurance_applications FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.farms f WHERE f.id = insurance_applications.farm_id AND f.user_id = auth.uid()));
DROP POLICY IF EXISTS "insurance_applications_update" ON public.insurance_applications;
CREATE POLICY "insurance_applications_update" ON public.insurance_applications FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.farms f WHERE f.id = insurance_applications.farm_id AND f.user_id = auth.uid()) OR is_platform_admin())
  WITH CHECK (EXISTS (SELECT 1 FROM public.farms f WHERE f.id = insurance_applications.farm_id AND f.user_id = auth.uid()));
DROP POLICY IF EXISTS "insurance_applications_delete" ON public.insurance_applications;
CREATE POLICY "insurance_applications_delete" ON public.insurance_applications FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.farms f WHERE f.id = insurance_applications.farm_id AND f.user_id = auth.uid()));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.insurance_applications TO authenticated;
REVOKE ALL ON public.insurance_applications FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.insurance_applications TO service_role;

CREATE TABLE IF NOT EXISTS public.insurance_application_animals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.insurance_applications(id) ON DELETE CASCADE,
  animal_id uuid REFERENCES public.animals(id) ON DELETE SET NULL,
  tag text NOT NULL, name text DEFAULT '', breed text DEFAULT '', sex text DEFAULT '',
  birth_date date, weight numeric, declared_value numeric, health_status text DEFAULT '',
  sequence integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_insurance_app_animals_application ON public.insurance_application_animals (application_id, sequence);
ALTER TABLE public.insurance_application_animals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "insurance_app_animals_select" ON public.insurance_application_animals;
CREATE POLICY "insurance_app_animals_select" ON public.insurance_application_animals FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.insurance_applications a JOIN public.farms f ON f.id = a.farm_id WHERE a.id = insurance_application_animals.application_id AND f.user_id = auth.uid()) OR is_platform_admin());
DROP POLICY IF EXISTS "insurance_app_animals_insert" ON public.insurance_application_animals;
CREATE POLICY "insurance_app_animals_insert" ON public.insurance_application_animals FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.insurance_applications a JOIN public.farms f ON f.id = a.farm_id WHERE a.id = insurance_application_animals.application_id AND f.user_id = auth.uid()));
DROP POLICY IF EXISTS "insurance_app_animals_update" ON public.insurance_application_animals;
CREATE POLICY "insurance_app_animals_update" ON public.insurance_application_animals FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.insurance_applications a JOIN public.farms f ON f.id = a.farm_id WHERE a.id = insurance_application_animals.application_id AND f.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.insurance_applications a JOIN public.farms f ON f.id = a.farm_id WHERE a.id = insurance_application_animals.application_id AND f.user_id = auth.uid()));
DROP POLICY IF EXISTS "insurance_app_animals_delete" ON public.insurance_application_animals;
CREATE POLICY "insurance_app_animals_delete" ON public.insurance_application_animals FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.insurance_applications a JOIN public.farms f ON f.id = a.farm_id WHERE a.id = insurance_application_animals.application_id AND f.user_id = auth.uid()));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.insurance_application_animals TO authenticated;
REVOKE ALL ON public.insurance_application_animals FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.insurance_application_animals TO service_role;

CREATE TABLE IF NOT EXISTS public.insurance_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.insurance_applications(id) ON DELETE CASCADE,
  document_type text NOT NULL DEFAULT 'signed_proposal',
  file_path text NOT NULL, file_name text NOT NULL, file_size integer,
  mime_type text DEFAULT 'application/pdf', modela_document_id text,
  uploaded_to_modela_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_insurance_documents_application ON public.insurance_documents (application_id);
ALTER TABLE public.insurance_documents ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "insurance_documents_select" ON public.insurance_documents;
CREATE POLICY "insurance_documents_select" ON public.insurance_documents FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.insurance_applications a JOIN public.farms f ON f.id = a.farm_id WHERE a.id = insurance_documents.application_id AND f.user_id = auth.uid()) OR is_platform_admin());
DROP POLICY IF EXISTS "insurance_documents_insert" ON public.insurance_documents;
CREATE POLICY "insurance_documents_insert" ON public.insurance_documents FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.insurance_applications a JOIN public.farms f ON f.id = a.farm_id WHERE a.id = insurance_documents.application_id AND f.user_id = auth.uid()));
DROP POLICY IF EXISTS "insurance_documents_update" ON public.insurance_documents;
CREATE POLICY "insurance_documents_update" ON public.insurance_documents FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.insurance_applications a JOIN public.farms f ON f.id = a.farm_id WHERE a.id = insurance_documents.application_id AND f.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.insurance_applications a JOIN public.farms f ON f.id = a.farm_id WHERE a.id = insurance_documents.application_id AND f.user_id = auth.uid()));
DROP POLICY IF EXISTS "insurance_documents_delete" ON public.insurance_documents;
CREATE POLICY "insurance_documents_delete" ON public.insurance_documents FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.insurance_applications a JOIN public.farms f ON f.id = a.farm_id WHERE a.id = insurance_documents.application_id AND f.user_id = auth.uid()));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.insurance_documents TO authenticated;
REVOKE ALL ON public.insurance_documents FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.insurance_documents TO service_role;

CREATE TABLE IF NOT EXISTS public.insurance_quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.insurance_applications(id) ON DELETE CASCADE,
  quote_reference text, modela_quote_ref text, status text NOT NULL DEFAULT 'PENDING',
  insurer_name text, premium numeric, modela_fee numeric, fee_tax numeric,
  total_payable numeric, accepted_total numeric, fee_accepted boolean DEFAULT false,
  terms_accepted boolean DEFAULT false, accepted_quote_ref text,
  exclusions jsonb DEFAULT '[]'::jsonb, policy_conditions jsonb DEFAULT '{}'::jsonb,
  quote_expiry date, insurer_response jsonb,
  requested_at timestamptz NOT NULL DEFAULT now(), responded_at timestamptz,
  accepted_at timestamptz, rejected_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT insurance_quotes_status_check CHECK (status IN ('PENDING','AVAILABLE','ACCEPTED','REJECTED','EXPIRED'))
);
CREATE INDEX IF NOT EXISTS idx_insurance_quotes_application ON public.insurance_quotes (application_id, created_at DESC);
ALTER TABLE public.insurance_quotes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "insurance_quotes_select" ON public.insurance_quotes;
CREATE POLICY "insurance_quotes_select" ON public.insurance_quotes FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.insurance_applications a JOIN public.farms f ON f.id = a.farm_id WHERE a.id = insurance_quotes.application_id AND f.user_id = auth.uid()) OR is_platform_admin());
DROP POLICY IF EXISTS "insurance_quotes_insert" ON public.insurance_quotes;
CREATE POLICY "insurance_quotes_insert" ON public.insurance_quotes FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.insurance_applications a JOIN public.farms f ON f.id = a.farm_id WHERE a.id = insurance_quotes.application_id AND f.user_id = auth.uid()));
DROP POLICY IF EXISTS "insurance_quotes_update" ON public.insurance_quotes;
CREATE POLICY "insurance_quotes_update" ON public.insurance_quotes FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.insurance_applications a JOIN public.farms f ON f.id = a.farm_id WHERE a.id = insurance_quotes.application_id AND f.user_id = auth.uid()) OR is_platform_admin())
  WITH CHECK (EXISTS (SELECT 1 FROM public.insurance_applications a JOIN public.farms f ON f.id = a.farm_id WHERE a.id = insurance_quotes.application_id AND f.user_id = auth.uid()) OR is_platform_admin());
DROP POLICY IF EXISTS "insurance_quotes_delete" ON public.insurance_quotes;
CREATE POLICY "insurance_quotes_delete" ON public.insurance_quotes FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.insurance_applications a JOIN public.farms f ON f.id = a.farm_id WHERE a.id = insurance_quotes.application_id AND f.user_id = auth.uid()));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.insurance_quotes TO authenticated;
REVOKE ALL ON public.insurance_quotes FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.insurance_quotes TO service_role;

CREATE TABLE IF NOT EXISTS public.insurance_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.insurance_applications(id) ON DELETE CASCADE,
  modela_event_id text UNIQUE, event_type text NOT NULL, event_description text DEFAULT '',
  modela_status text, event_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_insurance_events_application ON public.insurance_events (application_id, occurred_at DESC);
ALTER TABLE public.insurance_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "insurance_events_select" ON public.insurance_events;
CREATE POLICY "insurance_events_select" ON public.insurance_events FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.insurance_applications a JOIN public.farms f ON f.id = a.farm_id WHERE a.id = insurance_events.application_id AND f.user_id = auth.uid()) OR is_platform_admin());
DROP POLICY IF EXISTS "insurance_events_insert" ON public.insurance_events;
CREATE POLICY "insurance_events_insert" ON public.insurance_events FOR INSERT TO authenticated WITH CHECK (false);
DROP POLICY IF EXISTS "insurance_events_update" ON public.insurance_events;
CREATE POLICY "insurance_events_update" ON public.insurance_events FOR UPDATE TO authenticated USING (false) WITH CHECK (false);
DROP POLICY IF EXISTS "insurance_events_delete" ON public.insurance_events;
CREATE POLICY "insurance_events_delete" ON public.insurance_events FOR DELETE TO authenticated USING (false);
GRANT SELECT ON public.insurance_events TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.insurance_events FROM authenticated, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.insurance_events TO service_role;

CREATE TABLE IF NOT EXISTS public.integration_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  api_endpoint text NOT NULL, request_method text NOT NULL DEFAULT 'GET',
  application_id uuid, modela_order_id text, http_status integer,
  error_details text, retry_count integer NOT NULL DEFAULT 0,
  processing_status text NOT NULL DEFAULT 'COMPLETED',
  request_timestamp timestamptz NOT NULL DEFAULT now(), response_time_ms integer,
  CONSTRAINT integration_log_processing_status_check CHECK (processing_status IN ('COMPLETED','FAILED','RETRYING','SKIPPED'))
);
CREATE INDEX IF NOT EXISTS idx_integration_log_recent ON public.integration_log (request_timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_integration_log_application ON public.integration_log (application_id) WHERE application_id IS NOT NULL;
ALTER TABLE public.integration_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "integration_log_select" ON public.integration_log;
CREATE POLICY "integration_log_select" ON public.integration_log FOR SELECT TO authenticated USING (is_platform_admin());
DROP POLICY IF EXISTS "integration_log_insert" ON public.integration_log;
CREATE POLICY "integration_log_insert" ON public.integration_log FOR INSERT TO authenticated WITH CHECK (false);
DROP POLICY IF EXISTS "integration_log_update" ON public.integration_log;
CREATE POLICY "integration_log_update" ON public.integration_log FOR UPDATE TO authenticated USING (false) WITH CHECK (false);
DROP POLICY IF EXISTS "integration_log_delete" ON public.integration_log;
CREATE POLICY "integration_log_delete" ON public.integration_log FOR DELETE TO authenticated USING (false);
GRANT SELECT ON public.integration_log TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.integration_log FROM authenticated, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.integration_log TO service_role;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('insurance-documents','insurance-documents',false,1048576,ARRAY['application/pdf'])
ON CONFLICT (id) DO NOTHING;
DROP POLICY IF EXISTS "insurance_docs_owner_read" ON storage.objects;
CREATE POLICY "insurance_docs_owner_read" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'insurance-documents' AND ((storage.foldername(name))[1] = auth.uid()::text OR is_platform_admin()));
DROP POLICY IF EXISTS "insurance_docs_owner_write" ON storage.objects;
CREATE POLICY "insurance_docs_owner_write" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'insurance-documents' AND (storage.foldername(name))[1] = auth.uid()::text);
DROP POLICY IF EXISTS "insurance_docs_owner_update" ON storage.objects;
CREATE POLICY "insurance_docs_owner_update" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'insurance-documents' AND (storage.foldername(name))[1] = auth.uid()::text)
  WITH CHECK (bucket_id = 'insurance-documents' AND (storage.foldername(name))[1] = auth.uid()::text);
DROP POLICY IF EXISTS "insurance_docs_owner_delete" ON storage.objects;
CREATE POLICY "insurance_docs_owner_delete" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'insurance-documents' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE SEQUENCE IF NOT EXISTS public.insurance_reference_seq START 1;

CREATE OR REPLACE FUNCTION public.generate_insurance_reference()
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_ref text; v_seq bigint;
BEGIN
  SELECT nextval('insurance_reference_seq') INTO v_seq;
  v_ref := 'DQI-INS-' || to_char(now(),'YYYY') || '-' || lpad(v_seq::text,6,'0');
  RETURN v_ref;
END;
$function$;
REVOKE EXECUTE ON FUNCTION public.generate_insurance_reference() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generate_insurance_reference() TO authenticated;

CREATE OR REPLACE FUNCTION public.get_insurance_application(p_application_id uuid)
RETURNS TABLE (
  id uuid, farm_id uuid, product_id uuid, modela_product_id text,
  application_reference text, modela_order_id text, idempotency_key text,
  status text, modela_status text, proposer jsonb, farm_details jsonb,
  veterinary jsonb, risk_history jsonb, cover jsonb, declarations jsonb,
  additional_info_requested jsonb, submitted_at timestamptz, created_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT is_platform_admin() AND NOT EXISTS (
    SELECT 1 FROM public.insurance_applications a JOIN public.farms f ON f.id = a.farm_id
    WHERE a.id = p_application_id AND f.user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Application not found or access denied' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT a.id, a.farm_id, a.product_id, a.modela_product_id,
    a.application_reference, a.modela_order_id, a.idempotency_key,
    a.status, a.modela_status, a.proposer, a.farm_details, a.veterinary,
    a.risk_history, a.cover, a.declarations, a.additional_info_requested,
    a.submitted_at, a.created_at
  FROM public.insurance_applications a WHERE a.id = p_application_id;
END;
$function$;
REVOKE EXECUTE ON FUNCTION public.get_insurance_application(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_insurance_application(uuid) TO authenticated, service_role;

-- Fixed: 9 columns matching the declared return type.
CREATE OR REPLACE FUNCTION public.admin_insurance_overview()
RETURNS TABLE (total_applications bigint, draft bigint, submitted bigint,
  underwriting bigint, quotations_available bigint, payments_pending bigint,
  active_policies bigint, issued_policies bigint, failed bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT is_platform_admin() THEN RAISE EXCEPTION 'Platform admin access required' USING ERRCODE = '42501'; END IF;
  RETURN QUERY SELECT
    count(*)::bigint,
    count(*) FILTER (WHERE status = 'DRAFT')::bigint,
    count(*) FILTER (WHERE status = 'SUBMITTED')::bigint,
    count(*) FILTER (WHERE status IN ('UNDERWRITING','ADDITIONAL_INFO_REQUIRED'))::bigint,
    count(*) FILTER (WHERE status IN ('QUOTATION_AVAILABLE','AWAITING_ACCEPTANCE'))::bigint,
    count(*) FILTER (WHERE status IN ('PAYMENT_INITIATED','PAYMENT_CONFIRMED','SETTLEMENT_PENDING'))::bigint,
    count(*) FILTER (WHERE status = 'ACTIVE')::bigint,
    count(*) FILTER (WHERE status IN ('POLICY_ISSUED','POLICY_ISSUANCE_PENDING'))::bigint,
    count(*) FILTER (WHERE status IN ('CANCELLED','EXPIRED'))::bigint
  FROM public.insurance_applications;
END;
$function$;
REVOKE EXECUTE ON FUNCTION public.admin_insurance_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_insurance_overview() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_integration_log(p_limit integer DEFAULT 50)
RETURNS TABLE (id uuid, api_endpoint text, request_method text, application_id uuid,
  modela_order_id text, http_status integer, error_details text, retry_count integer,
  processing_status text, request_timestamp timestamptz, response_time_ms integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_limit integer;
BEGIN
  IF NOT is_platform_admin() THEN RAISE EXCEPTION 'Platform admin access required' USING ERRCODE = '42501'; END IF;
  v_limit := least(greatest(coalesce(p_limit,50),1),200);
  RETURN QUERY SELECT l.id, l.api_endpoint, l.request_method, l.application_id,
    l.modela_order_id, l.http_status, l.error_details, l.retry_count,
    l.processing_status, l.request_timestamp, l.response_time_ms
  FROM public.integration_log l ORDER BY l.request_timestamp DESC LIMIT v_limit;
END;
$function$;
REVOKE EXECUTE ON FUNCTION public.admin_integration_log(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_integration_log(integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.sync_insurance_application_status(
  p_application_id uuid, p_modela_status text, p_modela_order_data jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_current text; v_new text; v_pol_num text; v_pol_start date; v_pol_end date; v_pol_url text;
BEGIN
  SELECT status INTO v_current FROM public.insurance_applications WHERE id = p_application_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Application not found' USING ERRCODE = 'P0002'; END IF;
  v_new := CASE p_modela_status
    WHEN 'submitted' THEN 'SUBMITTED' WHEN 'underwriting' THEN 'UNDERWRITING'
    WHEN 'additional_info_required' THEN 'ADDITIONAL_INFO_REQUIRED'
    WHEN 'quotation_available' THEN 'QUOTATION_AVAILABLE' WHEN 'awaiting_acceptance' THEN 'AWAITING_ACCEPTANCE'
    WHEN 'payment_initiated' THEN 'PAYMENT_INITIATED' WHEN 'payment_confirmed' THEN 'PAYMENT_CONFIRMED'
    WHEN 'settlement_pending' THEN 'SETTLEMENT_PENDING' WHEN 'policy_issuance_pending' THEN 'POLICY_ISSUANCE_PENDING'
    WHEN 'policy_issued' THEN 'POLICY_ISSUED' WHEN 'active' THEN 'ACTIVE'
    WHEN 'expired' THEN 'EXPIRED' WHEN 'cancelled' THEN 'CANCELLED' ELSE v_current END;
  IF v_new = 'ACTIVE' AND v_current IN ('ACTIVE','EXPIRED','CANCELLED') THEN v_new := v_current; END IF;
  v_pol_num := p_modela_order_data->'policy'->>'number';
  v_pol_start := (p_modela_order_data->'policy'->>'start_date')::date;
  v_pol_end := (p_modela_order_data->'policy'->>'end_date')::date;
  v_pol_url := p_modela_order_data->'policy'->>'document_url';
  UPDATE public.insurance_applications SET status=v_new, modela_status=p_modela_status,
    modela_response=p_modela_order_data,
    payment_confirmed_at = CASE WHEN v_new='PAYMENT_CONFIRMED' AND payment_confirmed_at IS NULL THEN now() ELSE payment_confirmed_at END,
    policy_issued_at = CASE WHEN v_new IN ('POLICY_ISSUED','ACTIVE') AND policy_issued_at IS NULL THEN now() ELSE policy_issued_at END,
    policy_number = COALESCE(v_pol_num, policy_number),
    policy_start_date = COALESCE(v_pol_start, policy_start_date),
    policy_end_date = COALESCE(v_pol_end, policy_end_date),
    policy_document_url = COALESCE(v_pol_url, policy_document_url),
    updated_at = now()
  WHERE id = p_application_id;
END;
$function$;
REVOKE EXECUTE ON FUNCTION public.sync_insurance_application_status(uuid, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_insurance_application_status(uuid, text, jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.record_insurance_event(
  p_application_id uuid, p_event_type text,
  p_modela_event_id text DEFAULT NULL,
  p_event_description text DEFAULT '',
  p_modela_status text DEFAULT NULL,
  p_event_data jsonb DEFAULT '{}'::jsonb,
  p_occurred_at timestamptz DEFAULT now()
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF p_modela_event_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.insurance_events WHERE modela_event_id = p_modela_event_id) THEN
    RETURN;
  END IF;
  INSERT INTO public.insurance_events (application_id, modela_event_id, event_type, event_description, modela_status, event_data, occurred_at)
  VALUES (p_application_id, p_modela_event_id, p_event_type, p_event_description, p_modela_status, p_event_data, p_occurred_at)
  ON CONFLICT (modela_event_id) DO NOTHING;
END;
$function$;
REVOKE EXECUTE ON FUNCTION public.record_insurance_event(uuid, text, text, text, text, jsonb, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_insurance_event(uuid, text, text, text, text, jsonb, timestamptz) TO service_role;

CREATE OR REPLACE FUNCTION public.log_integration_request(
  p_api_endpoint text, p_request_method text DEFAULT 'GET',
  p_application_id uuid DEFAULT NULL, p_modela_order_id text DEFAULT NULL,
  p_http_status integer DEFAULT NULL, p_error_details text DEFAULT NULL,
  p_retry_count integer DEFAULT 0, p_processing_status text DEFAULT 'COMPLETED',
  p_response_time_ms integer DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_id uuid;
BEGIN
  INSERT INTO public.integration_log (api_endpoint, request_method, application_id, modela_order_id, http_status, error_details, retry_count, processing_status, response_time_ms)
  VALUES (p_api_endpoint, p_request_method, p_application_id, p_modela_order_id, p_http_status, p_error_details, p_retry_count, p_processing_status, p_response_time_ms)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$function$;
REVOKE EXECUTE ON FUNCTION public.log_integration_request(text, text, uuid, text, integer, text, integer, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_integration_request(text, text, uuid, text, integer, text, integer, text, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.touch_insurance_application_updated_at()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN NEW.updated_at := now(); RETURN NEW; END;
$function$;
DROP TRIGGER IF EXISTS trg_insurance_applications_updated_at ON public.insurance_applications;
CREATE TRIGGER trg_insurance_applications_updated_at BEFORE UPDATE ON public.insurance_applications FOR EACH ROW EXECUTE FUNCTION public.touch_insurance_application_updated_at();
REVOKE EXECUTE ON FUNCTION public.touch_insurance_application_updated_at() FROM PUBLIC, anon;
