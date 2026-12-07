-- Private KYC storage for driver onboarding documents.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'driver-kyc',
  'driver-kyc',
  false,
  10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 10485760,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "driver_kyc_select_own_or_admin" ON storage.objects;
CREATE POLICY "driver_kyc_select_own_or_admin" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'driver-kyc'
    AND (
      (storage.foldername(name))[1] = (select auth.uid())::text
      OR is_platform_admin()
    )
  );

DROP POLICY IF EXISTS "driver_kyc_insert_own" ON storage.objects;
CREATE POLICY "driver_kyc_insert_own" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'driver-kyc'
    AND (storage.foldername(name))[1] = (select auth.uid())::text
  );

DROP POLICY IF EXISTS "driver_kyc_update_own" ON storage.objects;
CREATE POLICY "driver_kyc_update_own" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'driver-kyc'
    AND (storage.foldername(name))[1] = (select auth.uid())::text
  )
  WITH CHECK (
    bucket_id = 'driver-kyc'
    AND (storage.foldername(name))[1] = (select auth.uid())::text
  );

DROP POLICY IF EXISTS "driver_kyc_delete_own" ON storage.objects;
CREATE POLICY "driver_kyc_delete_own" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'driver-kyc'
    AND (storage.foldername(name))[1] = (select auth.uid())::text
  );
