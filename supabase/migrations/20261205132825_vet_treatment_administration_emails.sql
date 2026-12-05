create or replace function public.trg_vet_email_treatment_administration()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_prescriber uuid;
begin
 select prescribed_by into v_prescriber
 from public.animal_treatments
 where id=new.treatment_id;
 if v_prescriber is not null and new.administered_by is distinct from v_prescriber then
  perform public.queue_vet_email_notification(
   v_prescriber,
   'vet_treatment_administered',
   'Treatment administration recorded',
   'A farm team member has recorded an administration for a treatment you prescribed. Open DairiQ to review the treatment history.',
   'vet-treatment-administration:'||new.id::text||':prescriber:'||v_prescriber::text
  );
 end if;
 return new;
end;
$$;
drop trigger if exists vet_email_treatment_administration_trigger on public.treatment_administrations;
create trigger vet_email_treatment_administration_trigger
after insert on public.treatment_administrations
for each row execute function public.trg_vet_email_treatment_administration();
revoke all on function public.trg_vet_email_treatment_administration() from public,anon,authenticated;