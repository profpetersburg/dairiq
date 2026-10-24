/*
# Delivery proof storage bucket

## Purpose
Private bucket for proof-of-delivery attachments (signed slips, delivery photos).
Object keys are namespaced `<driver_id>/<assignment_id>/<kind>-<timestamp>-<filename>`,
so the first path segment is the owning driver and the second is the assignment the
evidence belongs to.

## Policies on storage.objects
Scoped to `bucket_id = 'delivery-proof'` only.
- SELECT: the owning driver, the supplier the assignment belongs to, the buyer of the
  order, or a platform administrator.
- INSERT: the owning driver only.
- UPDATE: the owning driver only.
- DELETE: nobody except a platform administrator. Delivery evidence is a dispute
  artefact; a driver must not be able to remove it after the fact.

## Notes
1. Nothing here is public. A leaked key grants nothing without an approved request.
2. 15 MB limit, image and PDF types only — enforced by the bucket, not the client.
*/

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'delivery-proof',
  'delivery-proof',
  false,
  15728640,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "delivery_proof_files_select" ON storage.objects;
CREATE POLICY "delivery_proof_files_select" ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'delivery-proof'
    AND (
      (storage.foldername(name))[1] = current_driver_id()::text
      OR is_platform_admin()
      OR EXISTS (
        SELECT 1 FROM delivery_assignments a
        WHERE a.id::text = (storage.foldername(name))[2]
          AND a.supplier_id = current_supplier_id()
      )
      OR EXISTS (
        SELECT 1 FROM delivery_assignments a
        JOIN marketplace_orders o ON o.id = a.order_id
        WHERE a.id::text = (storage.foldername(name))[2]
          AND o.buyer_user_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS "delivery_proof_files_insert" ON storage.objects;
CREATE POLICY "delivery_proof_files_insert" ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'delivery-proof'
    AND (storage.foldername(name))[1] = current_driver_id()::text
  );

DROP POLICY IF EXISTS "delivery_proof_files_update" ON storage.objects;
CREATE POLICY "delivery_proof_files_update" ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'delivery-proof'
    AND (storage.foldername(name))[1] = current_driver_id()::text
  )
  WITH CHECK (
    bucket_id = 'delivery-proof'
    AND (storage.foldername(name))[1] = current_driver_id()::text
  );

DROP POLICY IF EXISTS "delivery_proof_files_delete" ON storage.objects;
CREATE POLICY "delivery_proof_files_delete" ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'delivery-proof'
    AND is_platform_admin()
  );
