-- Production Modela post-issuance servicing audit records.
-- These records mirror Modela intake and status; DairiQ cannot amend policy terms or adjudicate claims.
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
  'Production Modela servicing intake audit records. Geminia is the licensed insurer and retains all policy and claims decisions.';
