/*
# Veterinary phase 5b — allow vets with an accepted service request to chat

1. Changes
- vet_conversations SELECT policy: additionally allows the veterinarian when
  an ACCEPTED vet_service_request exists for the farm/vet pair (previously only
  vet_has_farm_access was checked, which requires an accepted farm link).
- vet_conversations INSERT policy: same additional branch, so a vet can open a
  conversation for a farm that accepted their service request even without an
  accepted farm_veterinarians link.

2. Security
- Both branches still require a genuine authorisation record (accepted link OR
  accepted service request); unrelated vets remain blocked.
- Idempotent: policies dropped and recreated; no data changes.
*/

DROP POLICY IF EXISTS "vet_conversations_select" ON vet_conversations;
CREATE POLICY "vet_conversations_select" ON vet_conversations
FOR SELECT TO authenticated
USING (
  user_has_farm_access(farm_id)
  OR vet_has_farm_access(farm_id, auth.uid())
  OR (
    auth.uid() = veterinarian_user_id
    AND EXISTS (
      SELECT 1 FROM vet_service_requests vsr
      WHERE vsr.farm_id = farm_id
        AND vsr.veterinarian_user_id = auth.uid()
        AND vsr.status = 'ACCEPTED'
    )
  )
);

DROP POLICY IF EXISTS "vet_conversations_insert" ON vet_conversations;
CREATE POLICY "vet_conversations_insert" ON vet_conversations
FOR INSERT TO authenticated
WITH CHECK (
  created_by = auth.uid()
  AND (animal_id IS NULL OR EXISTS (
    SELECT 1 FROM animals a WHERE a.id = animal_id AND a.farm_id = farm_id
  ))
  AND (
    user_has_farm_access(farm_id)
    OR vet_has_farm_access(farm_id, auth.uid())
    OR (
      auth.uid() = veterinarian_user_id
      AND EXISTS (
        SELECT 1 FROM vet_service_requests vsr
        WHERE vsr.farm_id = farm_id
          AND vsr.veterinarian_user_id = auth.uid()
          AND vsr.status = 'ACCEPTED'
      )
    )
  )
  AND (
    EXISTS (
      SELECT 1 FROM farm_veterinarians fv
      WHERE fv.farm_id = farm_id
        AND fv.veterinarian_user_id = veterinarian_user_id
        AND fv.status = 'ACCEPTED'
    )
    OR EXISTS (
      SELECT 1 FROM vet_service_request_auth() vsr
      WHERE vsr.farm_id = farm_id
        AND vsr.veterinarian_user_id = veterinarian_user_id
    )
  )
);
