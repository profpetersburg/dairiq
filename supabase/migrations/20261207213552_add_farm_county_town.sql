alter table public.farms
  add column if not exists county text,
  add column if not exists town text;
