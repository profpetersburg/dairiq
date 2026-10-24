/*
# Marketplace KYC storage bucket

## Purpose
Creates the PRIVATE storage bucket that holds supplier identity and business documents
(uploaded by the supplier onboarding flow), plus tenant-scoped access policies.

Kept in its own migration so that a storage API failure cannot roll back the relational
marketplace schema applied by the previous migration.

## 1. Bucket
- `supplier-kyc` — `public = false`. Nothing in this bucket is served without an
  authenticated, policy-approved request. Object keys are namespaced
  `<supplier_id>/<uuid>-<filename>` so a policy can scope by the first path segment.

## 2. Policies on `storage.objects`
Scoped to `bucket_id = 'supplier-kyc'` only, so no other bucket is affected.
- SELECT: the owning supplier, or a platform administrator (KYC reviewers).
- INSERT: the owning supplier only.
- UPDATE: the owning supplier only.
- DELETE: the owning supplier only.

The owner check is `current_supplier_id()`, a SECURITY DEFINER function created in the
previous migration, so the policy does not have to read `suppliers` under RLS.

## 3. Notes
1. Documents are never publicly readable, so a leaked object key alone grants nothing.
2. Reviewers can read but not write or delete supplier documents, so a reviewer cannot
   tamper with evidence.
3. Suppliers keep DELETE so they can withdraw a document. Approval gating for deletion
   is enforced on the `supplier_kyc_documents` row policy, not here.
4. No `service_role` policy is needed: the service role bypasses RLS on storage.
*/

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'supplier-kyc',
  'supplier-kyc',
  false,
  10485760,
  ARRAY[
    'image/jpeg', 'image/png', 'image/webp', 'image/heic',
    'application/pdf'
  ]
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "supplier_kyc_select" ON storage.objects;
CREATE POLICY "supplier_kyc_select" ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'supplier-kyc'
    AND (
      (storage.foldername(name))[1] = current_supplier_id()::text
      OR is_platform_admin()
    )
  );

DROP POLICY IF EXISTS "supplier_kyc_insert" ON storage.objects;
CREATE POLICY "supplier_kyc_insert" ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'supplier-kyc'
    AND (storage.foldername(name))[1] = current_supplier_id()::text
  );

DROP POLICY IF EXISTS "supplier_kyc_update" ON storage.objects;
CREATE POLICY "supplier_kyc_update" ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'supplier-kyc'
    AND (storage.foldername(name))[1] = current_supplier_id()::text
  )
  WITH CHECK (
    bucket_id = 'supplier-kyc'
    AND (storage.foldername(name))[1] = current_supplier_id()::text
  );

DROP POLICY IF EXISTS "supplier_kyc_delete" ON storage.objects;
CREATE POLICY "supplier_kyc_delete" ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'supplier-kyc'
    AND (storage.foldername(name))[1] = current_supplier_id()::text
  );
