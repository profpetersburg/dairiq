ALTER TABLE public.driver_kyc_documents
  DROP CONSTRAINT IF EXISTS driver_kyc_documents_document_type_check;

ALTER TABLE public.driver_kyc_documents
  ADD CONSTRAINT driver_kyc_documents_document_type_check
  CHECK (document_type IN (
    'national-id-front',
    'national-id-back',
    'driving-licence',
    'vehicle-logbook',
    'vehicle-photo',
    'driver-selfie'
  ));
