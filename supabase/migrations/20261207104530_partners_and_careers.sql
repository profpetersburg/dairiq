-- Public partners, career vacancies and candidate applications.
-- All management access is restricted to platform super admins.

create table if not exists public.site_partners (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 120),
  description text not null default '',
  website_url text not null check (website_url ~ '^https://'),
  logo_url text,
  display_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.job_vacancies (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 3 and 160),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  department text not null default '',
  location text not null default 'Kenya / Remote',
  employment_type text not null default 'Full-time',
  summary text not null default '',
  description text not null default '',
  requirements text not null default '',
  closing_date date,
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.job_applications (
  id uuid primary key default gen_random_uuid(),
  vacancy_id uuid references public.job_vacancies(id) on delete set null,
  vacancy_title text not null,
  full_name text not null check (char_length(trim(full_name)) between 2 and 160),
  email text not null check (email ~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$'),
  phone text not null default '',
  linkedin_url text,
  cv_url text,
  cover_letter text not null default '',
  status text not null default 'NEW' check (status in ('NEW','REVIEWING','SHORTLISTED','REJECTED','ACCEPTED')),
  admin_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists site_partners_public_order_idx on public.site_partners (is_active, display_order, name);
create index if not exists job_vacancies_public_idx on public.job_vacancies (is_published, closing_date);
create unique index if not exists job_applications_one_per_role_email_idx on public.job_applications (vacancy_id, lower(email)) where vacancy_id is not null;
create index if not exists job_applications_vacancy_created_idx on public.job_applications (vacancy_id, created_at desc);
create index if not exists job_applications_status_created_idx on public.job_applications (status, created_at desc);

alter table public.site_partners enable row level security;
alter table public.job_vacancies enable row level security;
alter table public.job_applications enable row level security;

drop policy if exists "Public can view active partners" on public.site_partners;
create policy "Public can view active partners" on public.site_partners
  for select to anon, authenticated using (is_active = true);

drop policy if exists "Super admins read all partners" on public.site_partners;
create policy "Super admins read all partners" on public.site_partners
  for select to authenticated using (public.is_super_admin());

drop policy if exists "Super admins manage partners" on public.site_partners;
create policy "Super admins manage partners" on public.site_partners
  for all to authenticated using (public.is_super_admin()) with check (public.is_super_admin());

drop policy if exists "Public can view published vacancies" on public.job_vacancies;
create policy "Public can view published vacancies" on public.job_vacancies
  for select to anon, authenticated using (
    is_published = true and (closing_date is null or closing_date >= current_date)
  );

drop policy if exists "Super admins read all vacancies" on public.job_vacancies;
create policy "Super admins read all vacancies" on public.job_vacancies
  for select to authenticated using (public.is_super_admin());

drop policy if exists "Super admins manage vacancies" on public.job_vacancies;
create policy "Super admins manage vacancies" on public.job_vacancies
  for all to authenticated using (public.is_super_admin()) with check (public.is_super_admin());

drop policy if exists "Public can submit job applications" on public.job_applications;
create policy "Public can submit job applications" on public.job_applications
  for insert to anon, authenticated
  with check (
    status = 'NEW'
    and admin_notes is null
    and char_length(trim(full_name)) between 2 and 160
    and char_length(trim(vacancy_title)) between 3 and 160
    and char_length(trim(cover_letter)) <= 10000
    and (linkedin_url is null or linkedin_url ~ '^https://')
    and (cv_url is null or cv_url ~ '^https://')
    and (vacancy_id is null or exists (
      select 1 from public.job_vacancies v
      where v.id = vacancy_id and v.is_published = true
        and (v.closing_date is null or v.closing_date >= current_date)
    ))
  );

drop policy if exists "Super admins read applications" on public.job_applications;
create policy "Super admins read applications" on public.job_applications
  for select to authenticated using (public.is_super_admin());

drop policy if exists "Super admins update applications" on public.job_applications;
create policy "Super admins update applications" on public.job_applications
  for update to authenticated using (public.is_super_admin())
  with check (public.is_super_admin());

revoke all on public.site_partners from anon, authenticated;
revoke all on public.job_vacancies from anon, authenticated;
revoke all on public.job_applications from anon, authenticated;
grant select on public.site_partners to anon, authenticated;
grant insert, update, delete on public.site_partners to authenticated;
grant select on public.job_vacancies to anon, authenticated;
grant insert, update, delete on public.job_vacancies to authenticated;
grant insert on public.job_applications to anon, authenticated;
grant select, update on public.job_applications to authenticated;

insert into public.site_partners (name, description, website_url, logo_url, display_order, is_active)
select 'Modela Insurance',
       'Livestock insurance partner supporting farmers with insurance solutions for their animals.',
       'https://www.modelainsurance.com/',
       '/partners/modela-wordmark.svg',
       10,
       true
where not exists (
  select 1 from public.site_partners where lower(name) = lower('Modela Insurance')
);
