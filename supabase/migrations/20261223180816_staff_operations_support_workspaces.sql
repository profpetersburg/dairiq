-- Existing handoff prerequisite: qualify OUT-column names and enforce exact requester identity.
CREATE OR REPLACE FUNCTION public.support_public_request_human(p_conversation_id uuid, p_token_hash text, p_reason text DEFAULT NULL::text)
 RETURNS TABLE(id uuid, ticket_number text, requester_role text, category text, status text, priority text, message_count integer, last_message_at timestamp with time zone, escalated_at timestamp with time zone, resolved_at timestamp with time zone, resolution text, created_at timestamp with time zone, visitor_name text, visitor_email text, visitor_phone text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
v_hash text := NULLIF(btrim(COALESCE(p_token_hash, '')), '');
v_row support_conversations;
BEGIN
IF v_hash IS NULL OR length(v_hash) < 32 THEN
RAISE EXCEPTION 'A visitor token is required' USING ERRCODE = '22023';
END IF;

SELECT c.* INTO v_row FROM support_conversations c WHERE c.id = p_conversation_id FOR UPDATE;
IF NOT FOUND THEN
RAISE EXCEPTION 'Conversation not found' USING ERRCODE = 'P0002';
END IF;

IF v_row.requester_user_id IS NOT NULL OR v_row.visitor_token_hash IS DISTINCT FROM v_hash THEN
RAISE EXCEPTION 'Conversation not found' USING ERRCODE = 'P0002';
END IF;

IF v_row.status IN ('RESOLVED', 'CLOSED') THEN
RAISE EXCEPTION 'This conversation is closed. Start a new one.' USING ERRCODE = '22023';
END IF;

IF v_row.status NOT IN ('WAITING_HUMAN', 'HUMAN') THEN
INSERT INTO support_messages (conversation_id, sender_role, sender_user_id, body)
VALUES (
p_conversation_id, 'SYSTEM', NULL,
'A DairiQ team member has been asked to join this conversation.'
);

UPDATE support_conversations AS c SET
status = 'WAITING_HUMAN',
escalated_at = COALESCE(c.escalated_at, now()),
escalated_reason = COALESCE(
NULLIF(btrim(COALESCE(p_reason, '')), ''),
c.escalated_reason,
'The person asked to speak to a human.'
),
ai_summary = COALESCE(
c.ai_summary,
NULLIF(btrim(COALESCE(p_reason, '')), ''),
'The person asked to speak to a human.'
),
message_count = c.message_count + 1,
last_message_at = now(),
updated_at = now()
WHERE c.id = p_conversation_id;

INSERT INTO support_audit_log (conversation_id, actor_user_id, actor_role, action, detail)
VALUES (p_conversation_id, NULL, 'USER', 'REQUESTED_HUMAN', p_reason);
END IF;

RETURN QUERY
SELECT c.id, c.ticket_number, c.requester_role, c.category, c.status, c.priority,
c.message_count, c.last_message_at, c.escalated_at, c.resolved_at,
c.resolution, c.created_at,
c.visitor_name, c.visitor_email, c.visitor_phone
FROM support_conversations c WHERE c.id = p_conversation_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.support_request_human(p_conversation_id uuid, p_reason text DEFAULT NULL::text)
 RETURNS TABLE(id uuid, ticket_number text, requester_role text, category text, status text, priority text, message_count integer, last_message_at timestamp with time zone, escalated_at timestamp with time zone, resolved_at timestamp with time zone, resolution text, created_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
v_uid uuid := auth.uid();
v_row support_conversations;
BEGIN
IF v_uid IS NULL THEN
RAISE EXCEPTION 'You must be signed in' USING ERRCODE = '42501';
END IF;

SELECT c.* INTO v_row FROM support_conversations c WHERE c.id = p_conversation_id FOR UPDATE;
IF NOT FOUND THEN
RAISE EXCEPTION 'Conversation not found' USING ERRCODE = 'P0002';
END IF;

IF v_row.requester_user_id IS DISTINCT FROM v_uid THEN
RAISE EXCEPTION 'This is not your conversation' USING ERRCODE = '42501';
END IF;

IF v_row.status IN ('WAITING_HUMAN', 'HUMAN') THEN
RETURN QUERY
SELECT c.id, c.ticket_number, c.requester_role, c.category, c.status, c.priority,
c.message_count, c.last_message_at, c.escalated_at, c.resolved_at,
c.resolution, c.created_at
FROM support_conversations c WHERE c.id = p_conversation_id;
RETURN;
END IF;

IF v_row.status IN ('RESOLVED', 'CLOSED') THEN
RAISE EXCEPTION 'This conversation is closed. Start a new one.' USING ERRCODE = '22023';
END IF;

INSERT INTO support_messages (conversation_id, sender_role, sender_user_id, body)
VALUES (
p_conversation_id, 'SYSTEM', NULL,
'A DairiQ team member has been asked to join this conversation.'
);

UPDATE support_conversations AS c SET
status = 'WAITING_HUMAN',
escalated_at = COALESCE(c.escalated_at, now()),
escalated_reason = COALESCE(
NULLIF(btrim(COALESCE(p_reason, '')), ''),
c.escalated_reason,
'The person asked to speak to a human.'
),
ai_summary = COALESCE(
c.ai_summary,
NULLIF(btrim(COALESCE(p_reason, '')), ''),
'The person asked to speak to a human.'
),
message_count = c.message_count + 1,
last_message_at = now(),
updated_at = now()
WHERE c.id = p_conversation_id;

INSERT INTO support_audit_log (conversation_id, actor_user_id, actor_role, action, detail)
VALUES (p_conversation_id, v_uid, 'USER', 'REQUESTED_HUMAN', p_reason);

RETURN QUERY
SELECT c.id, c.ticket_number, c.requester_role, c.category, c.status, c.priority,
c.message_count, c.last_message_at, c.escalated_at, c.resolved_at,
c.resolution, c.created_at
FROM support_conversations c WHERE c.id = p_conversation_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.support_send_message(p_conversation_id uuid, p_body text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
v_uid uuid := auth.uid();
v_row support_conversations;
v_id uuid;
BEGIN
IF v_uid IS NULL THEN
RAISE EXCEPTION 'You must be signed in to send a message' USING ERRCODE = '42501';
END IF;

IF p_body IS NULL OR length(btrim(p_body)) = 0 THEN
RAISE EXCEPTION 'Write a message before sending' USING ERRCODE = '22023';
END IF;

SELECT * INTO v_row FROM support_conversations WHERE id = p_conversation_id FOR UPDATE;
IF NOT FOUND THEN
RAISE EXCEPTION 'Conversation not found' USING ERRCODE = 'P0002';
END IF;

IF v_row.requester_user_id IS DISTINCT FROM v_uid THEN
RAISE EXCEPTION 'This is not your conversation' USING ERRCODE = '42501';
END IF;

IF v_row.status IN ('RESOLVED', 'CLOSED') THEN
RAISE EXCEPTION 'This conversation is closed. Start a new one.' USING ERRCODE = '22023';
END IF;

PERFORM support_rate_limit_ok(p_conversation_id);

INSERT INTO support_messages (conversation_id, sender_role, sender_user_id, body)
VALUES (p_conversation_id, 'USER', v_uid, left(btrim(p_body), 4000))
RETURNING id INTO v_id;

UPDATE support_conversations SET
message_count = message_count + 1,
last_message_at = now(),
updated_at = now()
WHERE id = p_conversation_id;

RETURN v_id;
END;
$function$;

-- Dedicated staff operations/support. No platform-admin role grants or direct client table access.
CREATE FUNCTION staff_acquisition.require_service_workspace(p_role text,p_admin boolean DEFAULT false)
RETURNS uuid LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE actor staff_acquisition.staff_directory;
BEGIN
  IF p_admin IS TRUE THEN RETURN staff_acquisition.require_staff_admin(); END IF;
  IF public.get_my_staff_workspace()->>'status' IS DISTINCT FROM 'ready'
    THEN RAISE EXCEPTION 'Verified staff session required' USING ERRCODE='42501'; END IF;
  SELECT * INTO actor FROM staff_acquisition.staff_directory WHERE auth_user_id=auth.uid() AND status='active';
  IF NOT FOUND OR actor.workspace_role IS DISTINCT FROM p_role OR p_role NOT IN ('operations','support')
    THEN RAISE EXCEPTION 'This staff workspace is not authorized' USING ERRCODE='42501'; END IF;
  RETURN actor.auth_user_id;
END;
$$;

-- Actual existing exception sources; thresholds are initial triage prompts, not fulfillment SLAs.
CREATE FUNCTION staff_acquisition.ops_exceptions()
RETURNS TABLE(kind text,subject_id uuid,reference text,source_status text,opened_at timestamptz,source_updated_at timestamptz,priority text)
LANGUAGE sql STABLE SET search_path='' AS $$
  WITH delivery AS MATERIALIZED (
    SELECT o.id,o.order_number,o.status,o.created_at,o.updated_at,o.accepted_at,o.dispatched_at,
      a.status AS assignment_status,a.created_at AS assignment_created,a.updated_at AS assignment_updated,a.failed_at,
      a.estimated_arrival_at,a.response_expires_at,a.accepted_at AS assignment_accepted,a.started_at,
      EXISTS(SELECT FROM public.delivery_assignments z WHERE z.order_id=o.id AND z.status IN ('ASSIGNED','ACCEPTED','IN_TRANSIT','ARRIVED')) AS live
    FROM public.marketplace_orders o LEFT JOIN LATERAL (
      SELECT x.* FROM public.delivery_assignments x WHERE x.order_id=o.id ORDER BY x.updated_at DESC,x.id DESC LIMIT 1
    ) a ON true WHERE o.fulfilment_method='DELIVERY' AND o.status IN ('ACCEPTED','PREPARING','DISPATCHED','OUT_FOR_DELIVERY')
  )
  SELECT 'supplier_acceptance',o.id,o.order_number,o.status,o.created_at,o.updated_at,'high'
    FROM public.marketplace_orders o WHERE o.status='PAID' AND o.updated_at<=now()-interval '1 hour'
  UNION ALL SELECT 'failed_delivery',d.id,d.order_number,coalesce(d.assignment_status,d.status),coalesce(d.failed_at,d.assignment_updated,d.updated_at),
    greatest(d.updated_at,d.assignment_updated),'critical'
    FROM delivery d WHERE NOT d.live AND d.assignment_status='FAILED'
  UNION ALL SELECT 'unassigned_delivery',d.id,d.order_number,d.status,coalesce(d.accepted_at,d.created_at),greatest(d.updated_at,d.assignment_updated),'high'
    FROM delivery d WHERE NOT d.live AND d.assignment_status IS DISTINCT FROM 'FAILED' AND d.updated_at<=now()-interval '30 minutes'
  UNION ALL SELECT 'overdue_delivery',o.id,o.order_number,a.status,
    coalesce(a.estimated_arrival_at,a.response_expires_at,a.started_at,a.accepted_at,a.created_at),greatest(o.updated_at,a.updated_at),'high'
    FROM public.marketplace_orders o JOIN public.delivery_assignments a ON a.order_id=o.id
    WHERE o.fulfilment_method='DELIVERY' AND o.status IN ('ACCEPTED','PREPARING','DISPATCHED','OUT_FOR_DELIVERY')
      AND ((a.status='ASSIGNED' AND a.response_expires_at<=now()-interval '5 minutes')
      OR (a.status IN ('ACCEPTED','IN_TRANSIT','ARRIVED') AND (a.estimated_arrival_at<=now()-interval '30 minutes'
        OR (a.estimated_arrival_at IS NULL AND coalesce(a.started_at,a.accepted_at,a.created_at)<=now()-interval '24 hours'))))
  UNION ALL SELECT 'collection_waiting',o.id,o.order_number,o.status,coalesce(o.dispatched_at,o.updated_at),o.updated_at,'medium'
    FROM public.marketplace_orders o WHERE o.fulfilment_method='COLLECTION' AND o.status='DISPATCHED'
      AND coalesce(o.dispatched_at,o.updated_at)<=now()-interval '24 hours'
  UNION ALL SELECT 'order_review',o.id,o.order_number,o.status,coalesce(o.disputed_at,o.updated_at),o.updated_at,'high'
    FROM public.marketplace_orders o WHERE o.status IN ('DISPUTED','REFUND_PENDING')
  UNION ALL SELECT 'supplier_verification',s.id,'Supplier '||upper(left(s.id::text,8)),s.status,s.created_at,s.updated_at,'medium'
    FROM public.suppliers s WHERE s.status='PENDING_VERIFICATION'
  UNION ALL SELECT 'driver_verification',d.id,'Driver '||upper(left(d.id::text,8)),d.verification_status,d.created_at,d.updated_at,'medium'
    FROM public.delivery_drivers d WHERE d.verification_status='PENDING_VERIFICATION' AND d.is_active IS NOT FALSE
  UNION ALL SELECT 'vet_verification',v.id,'Vet '||upper(left(v.id::text,8)),v.verification_status,v.created_at,v.updated_at,'medium'
    FROM public.veterinarian_profiles v WHERE v.verification_status IN ('PENDING','UNDER_REVIEW')
  UNION ALL SELECT 'insurance_quote',i.id,i.application_reference,i.status,coalesce(i.submitted_at,i.quote_requested_at,i.created_at),i.updated_at,'high'
    FROM public.insurance_applications i WHERE i.status IN ('SUBMITTED','UNDERWRITING')
      AND coalesce(i.submitted_at,i.quote_requested_at,i.created_at)<=now()-interval '15 days'
$$;

CREATE TABLE staff_acquisition.ops_triage (
  kind text NOT NULL,subject_id uuid NOT NULL,source_updated_at timestamptz NOT NULL,
  state text NOT NULL CHECK(state IN ('reviewing','escalated','reviewed')),
  owner_user_id uuid NOT NULL, revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
  latest_note text NOT NULL CHECK(length(btrim(latest_note)) BETWEEN 3 AND 500),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(kind,subject_id,source_updated_at)
);
CREATE TABLE staff_acquisition.ops_triage_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),kind text NOT NULL,subject_id uuid NOT NULL,source_updated_at timestamptz NOT NULL,
  revision integer NOT NULL,actor_user_id uuid NOT NULL,state text NOT NULL CHECK(state IN ('reviewing','escalated','reviewed')),
  note text NOT NULL CHECK(length(btrim(note)) BETWEEN 3 AND 500),created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(kind,subject_id,source_updated_at) REFERENCES staff_acquisition.ops_triage(kind,subject_id,source_updated_at) ON DELETE RESTRICT,
  UNIQUE(kind,subject_id,source_updated_at,revision)
);
ALTER TABLE staff_acquisition.ops_triage ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_acquisition.ops_triage_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON staff_acquisition.ops_triage,staff_acquisition.ops_triage_events FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.staff_ops_queue(p_admin boolean DEFAULT false,p_kind text DEFAULT NULL,p_state text DEFAULT NULL,p_limit integer DEFAULT 25,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=staff_acquisition.require_service_workspace('operations',p_admin); result jsonb;
BEGIN
  IF p_state IS NOT NULL AND p_state NOT IN ('unreviewed','reviewing','escalated','reviewed')
  THEN RAISE EXCEPTION 'Invalid triage state' USING ERRCODE='22023'; END IF;
  WITH rows AS MATERIALIZED (
    SELECT e.*,coalesce(t.state,'unreviewed') AS state,coalesce(t.revision,0) AS revision,
      t.latest_note,t.owner_user_id,t.updated_at AS reviewed_at,
      coalesce(s.display_name,CASE WHEN t.owner_user_id IS NOT NULL THEN 'Super Admin' END) AS owner_name,
      (p_admin IS TRUE OR t.owner_user_id IS NULL OR t.owner_user_id=actor
        OR EXISTS(SELECT FROM staff_acquisition.staff_directory former WHERE former.auth_user_id=t.owner_user_id AND former.status='deactivated')) AS can_edit
    FROM staff_acquisition.ops_exceptions() e LEFT JOIN staff_acquisition.ops_triage t
    USING(kind,subject_id,source_updated_at) LEFT JOIN staff_acquisition.staff_directory s ON s.auth_user_id=t.owner_user_id
  ), filtered AS MATERIALIZED (
    SELECT * FROM rows WHERE (p_kind IS NULL OR kind=p_kind) AND (p_state IS NULL OR state=p_state)
  ), page AS (
    SELECT * FROM filtered ORDER BY CASE state WHEN 'escalated' THEN 0 WHEN 'unreviewed' THEN 1 WHEN 'reviewing' THEN 2 ELSE 3 END,
      CASE priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 ELSE 2 END,opened_at,kind,subject_id
    LIMIT least(greatest(coalesce(p_limit,25),1),25) OFFSET greatest(coalesce(p_offset,0),0)
  )
  SELECT jsonb_build_object('asOf',now(),'total',(SELECT count(*) FROM filtered),
    'summary',(SELECT jsonb_build_object('total',count(*),'unreviewed',count(*) FILTER(WHERE state='unreviewed'),
      'reviewing',count(*) FILTER(WHERE state='reviewing'),'escalated',count(*) FILTER(WHERE state='escalated'),
      'reviewed',count(*) FILTER(WHERE state='reviewed')) FROM rows),
    'categories',coalesce((SELECT jsonb_agg(jsonb_build_object('kind',k.kind,'count',k.total) ORDER BY k.kind) FROM
      (SELECT kind,count(*) total FROM rows GROUP BY kind) k),'[]'::jsonb),
    'items',coalesce((SELECT jsonb_agg(jsonb_build_object('kind',kind,'subjectId',subject_id,'reference',reference,'sourceStatus',source_status,
      'openedAt',opened_at,'sourceUpdatedAt',source_updated_at,'priority',priority,'state',state,'revision',revision,
      'ownerName',owner_name,'latestNote',latest_note,'reviewedAt',reviewed_at,'canEdit',can_edit)
      ORDER BY CASE state WHEN 'escalated' THEN 0 WHEN 'unreviewed' THEN 1 WHEN 'reviewing' THEN 2 ELSE 3 END,
      CASE priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 ELSE 2 END,opened_at,kind,subject_id) FROM page),'[]'::jsonb)) INTO result;
  RETURN result;
END;
$$;

CREATE FUNCTION public.staff_ops_review(p_admin boolean,p_kind text,p_subject_id uuid,p_source_updated_at timestamptz,p_expected_revision integer,p_state text,p_note text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=staff_acquisition.require_service_workspace('operations',p_admin); current_row staff_acquisition.ops_triage; next_revision integer;
BEGIN
  IF p_state IS NULL OR p_state NOT IN ('reviewing','escalated','reviewed') OR p_expected_revision IS NULL OR p_expected_revision<0
    OR p_note IS NULL OR length(btrim(p_note)) NOT BETWEEN 3 AND 500
  THEN RAISE EXCEPTION 'Valid triage state and note required' USING ERRCODE='22023'; END IF;
  IF NOT EXISTS(SELECT FROM staff_acquisition.ops_exceptions() e WHERE e.kind=p_kind AND e.subject_id=p_subject_id AND e.source_updated_at=p_source_updated_at)
  THEN RAISE EXCEPTION 'Exception changed or cleared; refresh the queue' USING ERRCODE='40001'; END IF;
  SELECT * INTO current_row FROM staff_acquisition.ops_triage WHERE kind=p_kind AND subject_id=p_subject_id
    AND source_updated_at=p_source_updated_at FOR UPDATE;
  IF coalesce(current_row.revision,0)<>p_expected_revision THEN RAISE EXCEPTION 'Triage changed; refresh the queue' USING ERRCODE='40001'; END IF;
  IF current_row.owner_user_id IS NOT NULL AND current_row.owner_user_id<>actor AND p_admin IS NOT TRUE
    AND NOT EXISTS(SELECT FROM staff_acquisition.staff_directory s WHERE s.auth_user_id=current_row.owner_user_id AND s.status='deactivated')
  THEN RAISE EXCEPTION 'Another staff member owns this review' USING ERRCODE='42501'; END IF;
  next_revision:=p_expected_revision+1;
  IF p_expected_revision=0 THEN
    INSERT INTO staff_acquisition.ops_triage(kind,subject_id,source_updated_at,state,owner_user_id,revision,latest_note)
      VALUES(p_kind,p_subject_id,p_source_updated_at,p_state,actor,next_revision,btrim(p_note)) ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN RAISE EXCEPTION 'Triage changed; refresh the queue' USING ERRCODE='40001'; END IF;
  ELSE
    UPDATE staff_acquisition.ops_triage SET state=p_state,owner_user_id=actor,revision=next_revision,latest_note=btrim(p_note),updated_at=now()
      WHERE kind=p_kind AND subject_id=p_subject_id AND source_updated_at=p_source_updated_at;
  END IF;
  INSERT INTO staff_acquisition.ops_triage_events(kind,subject_id,source_updated_at,revision,actor_user_id,state,note)
    VALUES(p_kind,p_subject_id,p_source_updated_at,next_revision,actor,p_state,btrim(p_note));
  RETURN next_revision;
END;
$$;

-- Reuse the existing support conversation/messages/audit tables and customer-facing read path.
-- An escalation marker reserves a ticket for platform administration until explicitly returned.
CREATE TABLE staff_acquisition.support_staff_escalations (
  conversation_id uuid PRIMARY KEY REFERENCES public.support_conversations(id) ON DELETE RESTRICT,
  active boolean NOT NULL DEFAULT true,raised_by uuid NOT NULL,reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 3 AND 2000),
  raised_at timestamptz NOT NULL DEFAULT now(),returned_by uuid,returned_at timestamptz,return_reason text,
  CHECK(active=(returned_at IS NULL))
);
ALTER TABLE staff_acquisition.support_staff_escalations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON staff_acquisition.support_staff_escalations FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION staff_acquisition.support_claimable(p_id uuid,p_status text,p_owner uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT p_status IN ('WAITING_HUMAN','HUMAN')
  AND (p_owner IS NULL OR (EXISTS(SELECT FROM staff_acquisition.staff_directory s WHERE s.auth_user_id=p_owner
      AND s.workspace_role='support' AND s.status='deactivated') AND NOT EXISTS(SELECT FROM public.platform_users p WHERE p.user_id=p_owner)))
  AND NOT EXISTS(SELECT FROM staff_acquisition.support_staff_escalations x WHERE x.conversation_id=p_id AND x.active)
$$;

CREATE FUNCTION public.staff_support_queue(p_scope text DEFAULT 'queue',p_limit integer DEFAULT 25,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=staff_acquisition.require_service_workspace('support',false); result jsonb;
BEGIN
  IF p_scope IS NULL OR p_scope NOT IN ('queue','mine','resolved') THEN RAISE EXCEPTION 'Invalid support queue' USING ERRCODE='22023'; END IF;
  WITH rows AS MATERIALIZED (
    SELECT c.id,c.ticket_number,c.requester_role,c.source,c.category,c.status,c.priority,c.last_message_at,c.escalated_at,c.created_at,
      CASE WHEN staff_acquisition.support_claimable(c.id,c.status,c.assigned_admin_user_id) THEN 'queue'
        WHEN c.assigned_admin_user_id=actor AND c.status IN ('HUMAN','WAITING_HUMAN') THEN 'mine'
        WHEN c.assigned_admin_user_id=actor AND c.status IN ('RESOLVED','CLOSED') THEN 'resolved' ELSE NULL END AS scope
    FROM public.support_conversations c WHERE c.status IN ('WAITING_HUMAN','HUMAN') OR c.assigned_admin_user_id=actor
  ), page AS (
    SELECT * FROM rows WHERE scope=p_scope ORDER BY CASE priority WHEN 'CRITICAL' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'MEDIUM' THEN 2 ELSE 3 END,
      CASE WHEN scope='queue' THEN coalesce(escalated_at,created_at) END ASC NULLS LAST,last_message_at DESC,id
    LIMIT least(greatest(coalesce(p_limit,25),1),25) OFFSET greatest(coalesce(p_offset,0),0)
  )
  SELECT jsonb_build_object('asOf',now(),'total',(SELECT count(*) FROM rows WHERE scope=p_scope),
    'summary',(SELECT jsonb_build_object('queue',count(*) FILTER(WHERE scope='queue'),'mine',count(*) FILTER(WHERE scope='mine'),
      'resolved',count(*) FILTER(WHERE scope='resolved')) FROM rows),
    'tickets',coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'ticketNumber',ticket_number,'requesterRole',requester_role,
      'source',source,'category',category,'status',status,'priority',priority,'lastMessageAt',last_message_at,'createdAt',created_at,'scope',scope)
      ORDER BY CASE priority WHEN 'CRITICAL' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'MEDIUM' THEN 2 ELSE 3 END,
      CASE WHEN scope='queue' THEN coalesce(escalated_at,created_at) END ASC NULLS LAST,last_message_at DESC,id) FROM page),'[]'::jsonb)) INTO result;
  RETURN result;
END;
$$;

CREATE FUNCTION public.staff_support_ticket(p_conversation_id uuid,p_limit integer DEFAULT 50,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=staff_acquisition.require_service_workspace('support',false); c public.support_conversations; result jsonb;
BEGIN
  SELECT * INTO c FROM public.support_conversations WHERE id=p_conversation_id AND assigned_admin_user_id=actor AND status IN ('WAITING_HUMAN','HUMAN','RESOLVED','CLOSED');
  IF NOT FOUND THEN RAISE EXCEPTION 'Only your assigned ticket is available' USING ERRCODE='42501'; END IF;
  WITH page AS (
    SELECT m.id,m.sender_role,m.body,m.created_at FROM public.support_messages m WHERE m.conversation_id=c.id
    ORDER BY m.created_at DESC,m.id DESC LIMIT least(greatest(coalesce(p_limit,50),1),100) OFFSET greatest(coalesce(p_offset,0),0)
  )
  SELECT jsonb_build_object('id',c.id,'ticketNumber',c.ticket_number,'status',c.status,'category',c.category,'priority',c.priority,
    'requesterRole',c.requester_role,'source',c.source,'internalNotes',right(coalesce(c.internal_notes,''),8000),'resolution',c.resolution,
    'totalMessages',(SELECT count(*) FROM public.support_messages m WHERE m.conversation_id=c.id),
    'messages',coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'senderRole',sender_role,'body',body,'createdAt',created_at)
      ORDER BY created_at,id) FROM page),'[]'::jsonb)) INTO result;
  RETURN result;
END;
$$;

-- Idempotent customer replies use the supplied request UUID for both message and audit record.
-- Other actions also share the unique audit request ID. No payment, role or farm APIs called.
CREATE FUNCTION public.staff_support_action(p_conversation_id uuid,p_action text,p_body text,p_request_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=staff_acquisition.require_service_workspace('support',false); c public.support_conversations;
  prior public.support_audit_log; message_text text:=nullif(btrim(p_body),''); audit_action text; audit_detail text; name text;
BEGIN
  IF p_request_id IS NULL OR p_action IS NULL OR p_action NOT IN ('claim','reply','note','resolve','release','escalate','priority')
    OR (p_action='reply' AND (message_text IS NULL OR length(message_text)>4000))
    OR (p_action IN ('note','release','escalate') AND (message_text IS NULL OR length(message_text) NOT BETWEEN 3 AND 2000))
    OR (p_action='resolve' AND (message_text IS NULL OR length(message_text) NOT BETWEEN 3 AND 1000))
    OR (p_action='priority' AND (message_text IS NULL OR message_text NOT IN ('CRITICAL','HIGH','MEDIUM','LOW')))
  THEN RAISE EXCEPTION 'Invalid support action or text' USING ERRCODE='22023'; END IF;
  audit_action:=CASE p_action WHEN 'claim' THEN 'ASSIGNED' WHEN 'reply' THEN 'REPLIED' WHEN 'note' THEN 'NOTE_ADDED'
    WHEN 'resolve' THEN 'RESOLVED' WHEN 'release' THEN 'STAFF_RELEASED' WHEN 'escalate' THEN 'STAFF_ESCALATED' ELSE 'PRIORITY_CHANGED' END;
  audit_detail:=CASE p_action WHEN 'claim' THEN actor::text WHEN 'reply' THEN left(message_text,500) ELSE message_text END;
  SELECT * INTO c FROM public.support_conversations WHERE id=p_conversation_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Ticket unavailable' USING ERRCODE='42501'; END IF;
  SELECT * INTO prior FROM public.support_audit_log WHERE id=p_request_id;
  IF FOUND THEN
    IF prior.actor_user_id IS DISTINCT FROM actor OR prior.conversation_id IS DISTINCT FROM c.id
      OR prior.action IS DISTINCT FROM audit_action OR prior.detail IS DISTINCT FROM audit_detail
      OR (p_action='reply' AND NOT EXISTS(SELECT FROM public.support_messages m WHERE m.id=p_request_id AND m.body=message_text))
      THEN RAISE EXCEPTION 'Request already used; refresh ticket' USING ERRCODE='40001'; END IF;
    RETURN true;
  END IF;
  IF p_action='claim' THEN
    IF NOT staff_acquisition.support_claimable(c.id,c.status,c.assigned_admin_user_id)
      AND NOT (c.assigned_admin_user_id IS NOT DISTINCT FROM actor AND c.status='WAITING_HUMAN'
        AND NOT EXISTS(SELECT FROM staff_acquisition.support_staff_escalations x WHERE x.conversation_id=c.id AND x.active))
      THEN RAISE EXCEPTION 'Ticket no longer available to claim' USING ERRCODE='42501'; END IF;
    UPDATE public.support_conversations SET status='HUMAN',assigned_admin_user_id=actor,
      escalated_at=coalesce(escalated_at,now()),updated_at=now() WHERE id=c.id;
  ELSE
    IF c.assigned_admin_user_id IS DISTINCT FROM actor OR c.status<>'HUMAN'
      THEN RAISE EXCEPTION 'Claim an active ticket before taking action' USING ERRCODE='42501'; END IF;
    SELECT display_name INTO name FROM staff_acquisition.staff_directory WHERE auth_user_id=actor;
    IF p_action='reply' THEN
      INSERT INTO public.support_messages(id,conversation_id,sender_role,sender_user_id,body) VALUES(p_request_id,c.id,'ADMIN',actor,message_text);
      UPDATE public.support_conversations SET first_response_at=coalesce(first_response_at,now()),message_count=message_count+1,
        last_message_at=now(),updated_at=now() WHERE id=c.id;
    ELSIF p_action='note' THEN
      UPDATE public.support_conversations SET internal_notes=concat_ws(E'\n',internal_notes,
        to_char(now() AT TIME ZONE 'Africa/Nairobi','YYYY-MM-DD HH24:MI')||' EAT · '||name||': '||message_text),updated_at=now() WHERE id=c.id;
    ELSIF p_action='resolve' THEN
      UPDATE public.support_conversations SET status='RESOLVED',resolution=message_text,resolved_at=now(),resolved_by=actor,updated_at=now() WHERE id=c.id;
    ELSIF p_action='priority' THEN
      UPDATE public.support_conversations SET priority=message_text,updated_at=now() WHERE id=c.id;
    ELSE
      IF p_action='escalate' THEN
        INSERT INTO staff_acquisition.support_staff_escalations(conversation_id,active,raised_by,reason)
          VALUES(c.id,true,actor,message_text) ON CONFLICT(conversation_id) DO UPDATE SET active=true,raised_by=excluded.raised_by,reason=excluded.reason,
          raised_at=now(),returned_by=NULL,returned_at=NULL,return_reason=NULL;
      END IF;
      UPDATE public.support_conversations SET status='WAITING_HUMAN',assigned_admin_user_id=NULL,
        escalated_at=coalesce(escalated_at,now()),escalated_reason=CASE WHEN p_action='escalate' THEN
          left(concat_ws(' | ',escalated_reason,'Staff admin review required: '||message_text),2000) ELSE escalated_reason END,
        internal_notes=concat_ws(E'\n',internal_notes,to_char(now() AT TIME ZONE 'Africa/Nairobi','YYYY-MM-DD HH24:MI')||' EAT · '||name||' · '||p_action||': '||message_text),
        updated_at=now() WHERE id=c.id;
    END IF;
  END IF;
  INSERT INTO public.support_audit_log(id,conversation_id,actor_user_id,actor_role,action,detail) VALUES(p_request_id,c.id,actor,'ADMIN',audit_action,audit_detail);
  RETURN true;
END;
$$;

CREATE FUNCTION public.staff_support_admin_escalations(p_limit integer DEFAULT 25,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
  PERFORM staff_acquisition.require_staff_admin();
  WITH rows AS MATERIALIZED (
    SELECT c.id,c.ticket_number,c.status,c.priority,c.category,x.reason,x.raised_at,
      coalesce(s.display_name,'Support staff') staff_name FROM staff_acquisition.support_staff_escalations x
      JOIN public.support_conversations c ON c.id=x.conversation_id LEFT JOIN staff_acquisition.staff_directory s ON s.auth_user_id=x.raised_by
      WHERE x.active AND c.status NOT IN ('RESOLVED','CLOSED')
  ), page AS (
    SELECT * FROM rows ORDER BY CASE priority WHEN 'CRITICAL' THEN 0 WHEN 'HIGH' THEN 1 ELSE 2 END,raised_at,id
    LIMIT least(greatest(coalesce(p_limit,25),1),25) OFFSET greatest(coalesce(p_offset,0),0)
  )
  SELECT jsonb_build_object('total',(SELECT count(*) FROM rows),'tickets',coalesce((SELECT jsonb_agg(
    jsonb_build_object('id',id,'ticketNumber',ticket_number,'status',status,'priority',priority,'category',category,'reason',reason,
      'raisedAt',raised_at,'staffName',staff_name) ORDER BY CASE priority WHEN 'CRITICAL' THEN 0 WHEN 'HIGH' THEN 1 ELSE 2 END,raised_at,id) FROM page),'[]'::jsonb)) INTO result;
  RETURN result;
END;
$$;

CREATE FUNCTION public.staff_support_admin_return(p_conversation_id uuid,p_reason text,p_request_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=staff_acquisition.require_staff_admin(); c public.support_conversations; prior public.support_audit_log;
BEGIN
  IF p_request_id IS NULL OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 3 AND 2000
  THEN RAISE EXCEPTION 'Handover reason required' USING ERRCODE='22023'; END IF;
  SELECT * INTO c FROM public.support_conversations WHERE id=p_conversation_id FOR UPDATE;
  IF NOT FOUND OR c.status IN ('CLOSED','RESOLVED') THEN RAISE EXCEPTION 'Ticket unavailable for return' USING ERRCODE='22023'; END IF;
  SELECT * INTO prior FROM public.support_audit_log WHERE id=p_request_id;
  IF FOUND THEN
    IF prior.actor_user_id IS DISTINCT FROM actor OR prior.conversation_id IS DISTINCT FROM c.id OR prior.action<>'STAFF_RETURNED'
      OR prior.detail IS DISTINCT FROM btrim(p_reason) THEN RAISE EXCEPTION 'Request already used' USING ERRCODE='40001'; END IF;
    RETURN true;
  END IF;
  UPDATE staff_acquisition.support_staff_escalations SET active=false,returned_by=actor,returned_at=now(),return_reason=btrim(p_reason)
    WHERE conversation_id=c.id AND active;
  IF NOT FOUND THEN RAISE EXCEPTION 'Escalation already handled' USING ERRCODE='40001'; END IF;
  UPDATE public.support_conversations SET status='WAITING_HUMAN',assigned_admin_user_id=NULL,
    internal_notes=concat_ws(E'\n',internal_notes,to_char(now() AT TIME ZONE 'Africa/Nairobi','YYYY-MM-DD HH24:MI')||' EAT · Super Admin returned to staff: '||btrim(p_reason)),
    updated_at=now() WHERE id=c.id;
  INSERT INTO public.support_audit_log(id,conversation_id,actor_user_id,actor_role,action,detail) VALUES(p_request_id,c.id,actor,'ADMIN','STAFF_RETURNED',btrim(p_reason));
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION staff_acquisition.require_service_workspace(text,boolean),staff_acquisition.ops_exceptions(),staff_acquisition.support_claimable(uuid,text,uuid)
FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.staff_ops_queue(boolean,text,text,integer,integer),public.staff_ops_review(boolean,text,uuid,timestamptz,integer,text,text),
  public.staff_support_queue(text,integer,integer),public.staff_support_ticket(uuid,integer,integer),
  public.staff_support_action(uuid,text,text,uuid),public.staff_support_admin_escalations(integer,integer),public.staff_support_admin_return(uuid,text,uuid)
FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staff_ops_queue(boolean,text,text,integer,integer),public.staff_ops_review(boolean,text,uuid,timestamptz,integer,text,text),
  public.staff_support_queue(text,integer,integer),public.staff_support_ticket(uuid,integer,integer),
  public.staff_support_action(uuid,text,text,uuid),public.staff_support_admin_escalations(integer,integer),public.staff_support_admin_return(uuid,text,uuid)
TO authenticated;
