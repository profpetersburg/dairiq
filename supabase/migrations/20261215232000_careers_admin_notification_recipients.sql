alter table public.site_settings
  add column if not exists careers_notification_emails text not null default '';

comment on column public.site_settings.careers_notification_emails is
  'Comma- or newline-separated administrator email addresses notified when a careers application is received. Blank falls back to contact_email.';
