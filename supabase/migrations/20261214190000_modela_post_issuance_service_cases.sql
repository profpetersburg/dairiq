-- Modela post-issuance service cases are persisted as immutable partner audit records.
create table if not exists public.insurance_service_cases (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.insurance_applications(id) on delete restrict,
  modela_case_id text not null unique,
  kind text not null check (kind in ('claim','cancellation','renewal','support')),
  partner_reference text not null,
  summary text not null,
  status text not null default 'received' check (status in ('received','reviewing','information_required','sent_to_insurer','closed')),
  insurer_reference text,
  provider_response jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists insurance_service_cases_application_created_idx
  on public.insurance_service_cases(application_id, created_at desc);
alter table public.insurance_service_cases enable row level security;
revoke all on public.insurance_service_cases from anon, authenticated;
comment on table public.insurance_service_cases is
  'Immutable Modela servicing intake records. Policy endorsement, cancellation, renewal and claims decisions remain with the licensed insurer.';
