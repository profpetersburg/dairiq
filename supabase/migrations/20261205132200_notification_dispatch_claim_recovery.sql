alter table public.subscription_notifications add column if not exists claimed_at timestamptz;
alter table public.vet_subscription_notifications add column if not exists claimed_at timestamptz;
create index if not exists idx_subscription_notifications_stale_claims on public.subscription_notifications(status,claimed_at) where status='PROCESSING';
create index if not exists idx_vet_subscription_notifications_stale_claims on public.vet_subscription_notifications(status,claimed_at) where status='PROCESSING';