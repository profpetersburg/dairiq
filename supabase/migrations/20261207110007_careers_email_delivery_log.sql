create table if not exists public.job_application_email_log (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.job_applications(id) on delete cascade,
  recipient_type text not null check (recipient_type in ('APPLICANT', 'RECRUITMENT')),
  recipient_email text not null,
  status text not null default 'PENDING' check (status in ('PENDING', 'PROCESSING', 'SENT', 'FAILED')),
  attempts integer not null default 0,
  provider_message_id text,
  last_error text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (application_id, recipient_type)
);
alter table public.job_application_email_log enable row level security;
revoke all on public.job_application_email_log from anon, authenticated;
grant all on public.job_application_email_log to service_role;
create index if not exists job_application_email_log_status_idx
  on public.job_application_email_log(status, updated_at);
