-- Restore consistent, relationship-scoped access for veterinary in-app chat.
-- Accepted service requests are valid access grants alongside accepted farm-vet links.

CREATE OR REPLACE FUNCTION public.vet_has_farm_access(
  p_farm_id uuid,
  p_user_id uuid DEFAULT NULL::uuid
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_user uuid := COALESCE(p_user_id, auth.uid());
BEGIN
  IF v_user IS NULL THEN
    RETURN false;
  END IF;

  IF v_actor IS NOT NULL
     AND p_user_id IS NOT NULL
     AND p_user_id <> v_actor
     AND NOT public.is_platform_super_admin() THEN
    RETURN false;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.platform_users
    WHERE user_id = v_user
      AND platform_role IN ('SUPER_ADMIN', 'SYSTEM_ADMIN')
  ) THEN
    RETURN true;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.farm_memberships
    WHERE farm_id = p_farm_id
      AND user_id = v_user
      AND status = 'ACTIVE'
  ) THEN
    RETURN true;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.farm_veterinarians fv
    JOIN public.veterinarian_profiles vp
      ON vp.user_id = fv.veterinarian_user_id
    WHERE fv.farm_id = p_farm_id
      AND fv.veterinarian_user_id = v_user
      AND fv.status = 'ACCEPTED'
      AND vp.verification_status = 'APPROVED'
  ) THEN
    RETURN true;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.vet_service_requests vsr
    JOIN public.veterinarian_profiles vp
      ON vp.user_id = vsr.veterinarian_user_id
    WHERE vsr.farm_id = p_farm_id
      AND vsr.veterinarian_user_id = v_user
      AND vsr.status = 'ACCEPTED'
      AND vp.verification_status = 'APPROVED'
  ) THEN
    RETURN true;
  END IF;

  RETURN false;
END;
$function$;

DROP POLICY IF EXISTS vet_conversations_insert ON public.vet_conversations;
CREATE POLICY vet_conversations_insert
ON public.vet_conversations
FOR INSERT
TO authenticated
WITH CHECK (
  created_by = (SELECT auth.uid())
  AND (
    animal_id IS NULL
    OR EXISTS (
      SELECT 1
      FROM public.animals a
      WHERE a.id = vet_conversations.animal_id
        AND a.farm_id = vet_conversations.farm_id
    )
  )
  AND (
    public.user_has_farm_access_with_subscription(farm_id)
    OR (
      veterinarian_user_id = (SELECT auth.uid())
      AND public.vet_has_farm_access(farm_id, (SELECT auth.uid()))
    )
    OR public.is_platform_super_admin()
  )
  AND (
    EXISTS (
      SELECT 1
      FROM public.farm_veterinarians fv
      WHERE fv.farm_id = vet_conversations.farm_id
        AND fv.veterinarian_user_id = vet_conversations.veterinarian_user_id
        AND fv.status = 'ACCEPTED'
    )
    OR EXISTS (
      SELECT 1
      FROM public.vet_service_requests vsr
      WHERE vsr.farm_id = vet_conversations.farm_id
        AND vsr.veterinarian_user_id = vet_conversations.veterinarian_user_id
        AND vsr.status = 'ACCEPTED'
        AND (
          vet_conversations.service_request_id IS NULL
          OR vsr.id = vet_conversations.service_request_id
        )
    )
  )
);

DROP POLICY IF EXISTS vet_conversations_select ON public.vet_conversations;
CREATE POLICY vet_conversations_select
ON public.vet_conversations
FOR SELECT
TO authenticated
USING (
  (
    public.user_has_farm_access_with_subscription(farm_id)
    OR (
      veterinarian_user_id = (SELECT auth.uid())
      AND public.vet_has_farm_access(farm_id, (SELECT auth.uid()))
    )
    OR public.is_platform_super_admin()
  )
  AND (
    EXISTS (
      SELECT 1
      FROM public.farm_veterinarians fv
      WHERE fv.farm_id = vet_conversations.farm_id
        AND fv.veterinarian_user_id = vet_conversations.veterinarian_user_id
        AND fv.status = 'ACCEPTED'
    )
    OR EXISTS (
      SELECT 1
      FROM public.vet_service_requests vsr
      WHERE vsr.farm_id = vet_conversations.farm_id
        AND vsr.veterinarian_user_id = vet_conversations.veterinarian_user_id
        AND vsr.status = 'ACCEPTED'
        AND (
          vet_conversations.service_request_id IS NULL
          OR vsr.id = vet_conversations.service_request_id
        )
    )
  )
);

DROP POLICY IF EXISTS vet_chat_messages_select ON public.vet_chat_messages;
CREATE POLICY vet_chat_messages_select
ON public.vet_chat_messages
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.vet_conversations vc
    WHERE vc.id = vet_chat_messages.conversation_id
      AND (
        public.user_has_farm_access_with_subscription(vc.farm_id)
        OR (
          vc.veterinarian_user_id = (SELECT auth.uid())
          AND public.vet_has_farm_access(vc.farm_id, (SELECT auth.uid()))
        )
        OR public.is_platform_super_admin()
      )
      AND (
        EXISTS (
          SELECT 1
          FROM public.farm_veterinarians fv
          WHERE fv.farm_id = vc.farm_id
            AND fv.veterinarian_user_id = vc.veterinarian_user_id
            AND fv.status = 'ACCEPTED'
        )
        OR EXISTS (
          SELECT 1
          FROM public.vet_service_requests vsr
          WHERE vsr.farm_id = vc.farm_id
            AND vsr.veterinarian_user_id = vc.veterinarian_user_id
            AND vsr.status = 'ACCEPTED'
            AND (
              vc.service_request_id IS NULL
              OR vsr.id = vc.service_request_id
            )
        )
      )
  )
);

DROP POLICY IF EXISTS vet_chat_messages_insert ON public.vet_chat_messages;
CREATE POLICY vet_chat_messages_insert
ON public.vet_chat_messages
FOR INSERT
TO authenticated
WITH CHECK (
  sender_user_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1
    FROM public.vet_conversations vc
    WHERE vc.id = vet_chat_messages.conversation_id
      AND (
        public.user_has_farm_access_with_subscription(vc.farm_id)
        OR (
          vc.veterinarian_user_id = (SELECT auth.uid())
          AND public.vet_has_farm_access(vc.farm_id, (SELECT auth.uid()))
        )
        OR public.is_platform_super_admin()
      )
      AND (
        EXISTS (
          SELECT 1
          FROM public.farm_veterinarians fv
          WHERE fv.farm_id = vc.farm_id
            AND fv.veterinarian_user_id = vc.veterinarian_user_id
            AND fv.status = 'ACCEPTED'
        )
        OR EXISTS (
          SELECT 1
          FROM public.vet_service_requests vsr
          WHERE vsr.farm_id = vc.farm_id
            AND vsr.veterinarian_user_id = vc.veterinarian_user_id
            AND vsr.status = 'ACCEPTED'
            AND (
              vc.service_request_id IS NULL
              OR vsr.id = vc.service_request_id
            )
        )
      )
  )
);

-- Keep chat attachment access aligned with the same conversation participant rules.
DROP POLICY IF EXISTS vet_chat_attach_read ON storage.objects;
CREATE POLICY vet_chat_attach_read
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'vet-chat-attachments'
  AND EXISTS (
    SELECT 1
    FROM public.vet_conversations vc
    WHERE vc.id::text = (storage.foldername(name))[1]
      AND (
        public.user_has_farm_access_with_subscription(vc.farm_id)
        OR (
          vc.veterinarian_user_id = (SELECT auth.uid())
          AND public.vet_has_farm_access(vc.farm_id, (SELECT auth.uid()))
        )
        OR public.is_platform_super_admin()
      )
      AND (
        EXISTS (
          SELECT 1
          FROM public.farm_veterinarians fv
          WHERE fv.farm_id = vc.farm_id
            AND fv.veterinarian_user_id = vc.veterinarian_user_id
            AND fv.status = 'ACCEPTED'
        )
        OR EXISTS (
          SELECT 1
          FROM public.vet_service_requests vsr
          WHERE vsr.farm_id = vc.farm_id
            AND vsr.veterinarian_user_id = vc.veterinarian_user_id
            AND vsr.status = 'ACCEPTED'
            AND (
              vc.service_request_id IS NULL
              OR vsr.id = vc.service_request_id
            )
        )
      )
  )
);

DROP POLICY IF EXISTS vet_chat_attach_upload ON storage.objects;
CREATE POLICY vet_chat_attach_upload
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'vet-chat-attachments'
  AND (storage.foldername(name))[2] = (SELECT auth.uid())::text
  AND EXISTS (
    SELECT 1
    FROM public.vet_conversations vc
    WHERE vc.id::text = (storage.foldername(name))[1]
      AND (
        public.user_has_farm_access_with_subscription(vc.farm_id)
        OR (
          vc.veterinarian_user_id = (SELECT auth.uid())
          AND public.vet_has_farm_access(vc.farm_id, (SELECT auth.uid()))
        )
        OR public.is_platform_super_admin()
      )
      AND (
        EXISTS (
          SELECT 1
          FROM public.farm_veterinarians fv
          WHERE fv.farm_id = vc.farm_id
            AND fv.veterinarian_user_id = vc.veterinarian_user_id
            AND fv.status = 'ACCEPTED'
        )
        OR EXISTS (
          SELECT 1
          FROM public.vet_service_requests vsr
          WHERE vsr.farm_id = vc.farm_id
            AND vsr.veterinarian_user_id = vc.veterinarian_user_id
            AND vsr.status = 'ACCEPTED'
            AND (
              vc.service_request_id IS NULL
              OR vsr.id = vc.service_request_id
            )
        )
      )
  )
);

DROP POLICY IF EXISTS vet_chat_attach_delete ON storage.objects;
CREATE POLICY vet_chat_attach_delete
ON storage.objects
FOR DELETE
TO authenticated
USING (
  bucket_id = 'vet-chat-attachments'
  AND (storage.foldername(name))[2] = (SELECT auth.uid())::text
  AND EXISTS (
    SELECT 1
    FROM public.vet_conversations vc
    WHERE vc.id::text = (storage.foldername(name))[1]
      AND (
        public.user_has_farm_access_with_subscription(vc.farm_id)
        OR (
          vc.veterinarian_user_id = (SELECT auth.uid())
          AND public.vet_has_farm_access(vc.farm_id, (SELECT auth.uid()))
        )
        OR public.is_platform_super_admin()
      )
      AND (
        EXISTS (
          SELECT 1
          FROM public.farm_veterinarians fv
          WHERE fv.farm_id = vc.farm_id
            AND fv.veterinarian_user_id = vc.veterinarian_user_id
            AND fv.status = 'ACCEPTED'
        )
        OR EXISTS (
          SELECT 1
          FROM public.vet_service_requests vsr
          WHERE vsr.farm_id = vc.farm_id
            AND vsr.veterinarian_user_id = vc.veterinarian_user_id
            AND vsr.status = 'ACCEPTED'
            AND (
              vc.service_request_id IS NULL
              OR vsr.id = vc.service_request_id
            )
        )
      )
  )
);


COMMENT ON FUNCTION public.vet_has_farm_access(uuid, uuid)
IS 'Returns true for active farm membership, accepted farm-veterinarian relationships, and accepted service requests; enforces self-scoped user checks.';
