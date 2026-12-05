create index if not exists idx_vet_email_outbox_user on public.vet_email_outbox(user_id,created_at desc);
