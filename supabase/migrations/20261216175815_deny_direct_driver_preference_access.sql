-- Explicit deny policy documents that clients must use the scoped RPCs; home coordinates are never directly queryable.
DROP POLICY IF EXISTS delivery_driver_preferences_no_direct_client_access
  ON public.delivery_driver_preferences;
CREATE POLICY delivery_driver_preferences_no_direct_client_access
  ON public.delivery_driver_preferences
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);