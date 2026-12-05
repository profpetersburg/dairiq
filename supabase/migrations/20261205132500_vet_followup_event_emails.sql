create or replace function public.trg_vet_email_followup()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare e text; s text; b text; k text;
begin
 if new.assigned_vet_user_id is null then return new; end if;
 if tg_op='INSERT' then
  e:='vet_followup_assigned'; s:='New animal health follow-up assigned';
  b:='A follow-up has been assigned to you in DairiQ. Open your Vet workspace to review the due date and case details.';
  k:='vet-followup:'||new.id::text||':assigned:'||new.assigned_vet_user_id::text;
 elsif new.assigned_vet_user_id is distinct from old.assigned_vet_user_id
    or new.due_date is distinct from old.due_date
    or new.status is distinct from old.status then
  e:='vet_followup_updated'; s:='Animal health follow-up updated';
  b:='A follow-up assigned to you has changed. Open your Vet workspace to review the latest due date and status.';
  k:='vet-followup:'||new.id::text||':updated:'||coalesce(new.updated_at::text,'')||':'||new.assigned_vet_user_id::text;
 else return new;
 end if;
 perform public.queue_vet_email_notification(new.assigned_vet_user_id,e,s,b,k);
 return new;
end;
$$;
drop trigger if exists vet_email_followup_trigger on public.animal_health_followups;
create trigger vet_email_followup_trigger
after insert or update of assigned_vet_user_id,due_date,status on public.animal_health_followups
for each row execute function public.trg_vet_email_followup();
revoke all on function public.trg_vet_email_followup() from public,anon,authenticated;