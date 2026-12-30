/*
# Finish locking two-step verification settings and re-scope supplier product writes

1. Security — `user_2fa_settings`
- Drops the leftover `update_own_2fa_settings` policy. Write privileges were already
  revoked from the client roles; removing the policy makes the table read-only for the
  browser in both the grant layer and the policy layer.

2. Security — `supplier_products`
- A later migration re-granted table-wide INSERT/UPDATE, which let a supplier write
  `stock_reserved` (the counter the atomic checkout path depends on) and forge
  `rating_avg` / `rating_count` on its own products.
- Re-grants INSERT and UPDATE only on the columns the product editor sends. Stock
  changes continue to work through the `set_product_stock` function.

3. Security — `supplier_kyc_documents`
- Table-wide INSERT let a supplier create a document row already marked
  `status = 'APPROVED'` with a forged `reviewed_by` / `reviewed_at`.
- Re-grants INSERT only on the six columns the upload flow sends.
*/

DROP POLICY IF EXISTS "update_own_2fa_settings" ON public.user_2fa_settings;

REVOKE INSERT, UPDATE ON public.supplier_products FROM anon, authenticated;

GRANT INSERT (
  supplier_id, name, description, category, brand, sku, unit, pack_size, pack_size_unit,
  currency, unit_price, image_path, stock_on_hand, low_stock_threshold, min_order_qty,
  max_order_qty, is_active, is_published, unit_weight_kg, unit_volume_litres, updated_at
) ON public.supplier_products TO authenticated;

GRANT UPDATE (
  name, description, category, brand, sku, unit, pack_size, pack_size_unit,
  currency, unit_price, image_path, low_stock_threshold, min_order_qty,
  max_order_qty, is_active, is_published, unit_weight_kg, unit_volume_litres, updated_at
) ON public.supplier_products TO authenticated;

REVOKE INSERT ON public.supplier_kyc_documents FROM anon, authenticated;

GRANT INSERT (
  supplier_id, document_type, storage_path, file_name, mime_type, file_size_bytes
) ON public.supplier_kyc_documents TO authenticated;
