-- Add signature_method column to track how the proposal was signed
ALTER TABLE insurance_applications
  ADD COLUMN IF NOT EXISTS signature_method text DEFAULT NULL;

-- Valid values: 'typed_name' or 'handwritten'
-- NULL means not yet signed
COMMENT ON COLUMN insurance_applications.signature_method IS
  'Records the electronic signing method: typed_name or handwritten';
