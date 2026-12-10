alter table public.insurance_applications
  add column if not exists proposal_signature_fingerprint text;

comment on column public.insurance_applications.proposal_signature_fingerprint is
  'SHA-256 fingerprint of proposal content at the time the handwritten signed proposal was uploaded. Workflow status updates do not alter this value.';
