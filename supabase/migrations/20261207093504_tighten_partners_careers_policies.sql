-- Keep one SELECT policy per role/action and separate public reads from admin writes.

drop policy if exists "Public can view active partners" on public.site_partners;
drop policy if exists "Super admins read all partners" on public.site_partners;
drop policy if exists "Super admins manage partners" on public.site_partners;

create policy "Anonymous visitors can view active partners" on public.site_partners
  for select to anon using (is_active = true);
create policy "Authenticated users can view active partners and admins all" on public.site_partners
  for select to authenticated using (is_active = true or public.is_super_admin());
create policy "Super admins insert partners" on public.site_partners
  for insert to authenticated with check (public.is_super_admin());
create policy "Super admins update partners" on public.site_partners
  for update to authenticated using (public.is_super_admin()) with check (public.is_super_admin());
create policy "Super admins delete partners" on public.site_partners
  for delete to authenticated using (public.is_super_admin());

drop policy if exists "Public can view published vacancies" on public.job_vacancies;
drop policy if exists "Super admins read all vacancies" on public.job_vacancies;
drop policy if exists "Super admins manage vacancies" on public.job_vacancies;

create policy "Anonymous visitors can view published vacancies" on public.job_vacancies
  for select to anon using (
    is_published = true and (closing_date is null or closing_date >= current_date)
  );
create policy "Authenticated users can view published vacancies and admins all" on public.job_vacancies
  for select to authenticated using (
    (is_published = true and (closing_date is null or closing_date >= current_date))
    or public.is_super_admin()
  );
create policy "Super admins insert vacancies" on public.job_vacancies
  for insert to authenticated with check (public.is_super_admin());
create policy "Super admins update vacancies" on public.job_vacancies
  for update to authenticated using (public.is_super_admin()) with check (public.is_super_admin());
create policy "Super admins delete vacancies" on public.job_vacancies
  for delete to authenticated using (public.is_super_admin());
