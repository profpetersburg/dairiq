create table if not exists public.careers_notification_settings (
  id integer primary key default 1 check (id = 1),
  recipient_emails text not null default '',
  updated_at timestamptz not null default now(),
  updated_by uuid
);

alter table public.careers_notification_settings enable row level security;

drop policy if exists "career notification settings super admin select" on public.careers_notification_settings;
create policy "career notification settings super admin select"
  on public.careers_notification_settings for select to authenticated
  using (public.is_super_admin());

drop policy if exists "career notification settings super admin insert" on public.careers_notification_settings;
create policy "career notification settings super admin insert"
  on public.careers_notification_settings for insert to authenticated
  with check (public.is_super_admin());

drop policy if exists "career notification settings super admin update" on public.careers_notification_settings;
create policy "career notification settings super admin update"
  on public.careers_notification_settings for update to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

revoke all on public.careers_notification_settings from anon, public;
grant select, insert, update on public.careers_notification_settings to authenticated;

insert into public.careers_notification_settings (id, recipient_emails)
values (1, '')
on conflict (id) do nothing;

alter table public.site_settings drop column if exists careers_notification_emails;
