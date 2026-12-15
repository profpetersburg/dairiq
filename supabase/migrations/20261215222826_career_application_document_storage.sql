-- Private candidate document storage for DairiQ Careers applications.
alter table public.job_applications
  add column if not exists cv_file_path text,
  add column if not exists cover_letter_file_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'career-applications',
  'career-applications',
  false,
  10485760,
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ]
)
on conflict (id) do update set
  public = false,
  file_size_limit = 10485760,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "career applicants upload documents" on storage.objects;
create policy "career applicants upload documents" on storage.objects
  for insert to anon, authenticated
  with check (
    bucket_id = 'career-applications'
    and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    and lower(storage.extension(name)) in ('pdf', 'doc', 'docx')
  );

drop policy if exists "career super admins read documents" on storage.objects;
create policy "career super admins read documents" on storage.objects
  for select to authenticated
  using (bucket_id = 'career-applications' and public.is_super_admin());

drop policy if exists "career super admins delete documents" on storage.objects;
create policy "career super admins delete documents" on storage.objects
  for delete to authenticated
  using (bucket_id = 'career-applications' and public.is_super_admin());

comment on column public.job_applications.cv_file_path is 'Private Storage object path for the applicant CV or resume.';
comment on column public.job_applications.cover_letter_file_path is 'Private Storage object path for the applicant cover letter.';
