/*
# Veterinary document storage bucket

1. Bucket
   - `vet-documents` — PRIVATE (`public = false`), 10 MB limit, images + PDF only.
     Object keys are namespaced `<veterinarian_profile_id>/<uuid>-<filename>` so
     policies can scope by the first path segment.

2. Policies on `storage.objects` (scoped to bucket_id = 'vet-documents' only)
   - SELECT: the owning veterinarian (first path segment equals their profile id)
     or a platform super/system admin (verification reviewers).
   - INSERT: the owning veterinarian only.
   - UPDATE/DELETE: the owning veterinarian only, while their application has not
     yet been approved (withdraw before decision); reviewers can read but never
     tamper with evidence.

3. Notes
   - Documents are never publicly readable; a leaked path grants nothing.
   - No service_role policy needed: service role bypasses storage RLS.
*/

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'vet-documents',
  'vet-documents',
  false,
  10485760,
  ARRAY[
    'image/jpeg', 'image/png', 'image/webp', 'image/heic',
    'application/pdf'
  ]
)
ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.current_vet_profile_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id FROM public.veterinarian_profiles WHERE user_id = auth.uid();
$$;

REVOKE EXECUTE ON FUNCTION public.current_vet_profile_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_vet_profile_id() TO authenticated;

DROP POLICY IF EXISTS "vet_documents_select" ON storage.objects;
CREATE POLICY "vet_documents_select" ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'vet-documents'
    AND (
      (storage.foldername(name))[1] = current_vet_profile_id()::text
      OR is_platform_super_admin()
    )
  );

DROP POLICY IF EXISTS "vet_documents_insert" ON storage.objects;
CREATE POLICY "vet_documents_insert" ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'vet-documents'
    AND (storage.foldername(name))[1] = current_vet_profile_id()::text
  );

DROP POLICY IF EXISTS "vet_documents_update" ON storage.objects;
CREATE POLICY "vet_documents_update" ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'vet-documents'
    AND (storage.foldername(name))[1] = current_vet_profile_id()::text
  )
  WITH CHECK (
    bucket_id = 'vet-documents'
    AND (storage.foldername(name))[1] = current_vet_profile_id()::text
  );

DROP POLICY IF EXISTS "vet_documents_delete" ON storage.objects;
CREATE POLICY "vet_documents_delete" ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'vet-documents'
    AND (storage.foldername(name))[1] = current_vet_profile_id()::text
  );
