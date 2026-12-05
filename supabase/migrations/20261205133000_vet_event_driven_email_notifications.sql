-- Event-driven emails to veterinarians via the durable veterinary notification outbox.
create or replace function public.queue_vet_email_notification(p_user_id uuid,p_event_type text,p_subject text,p_body text,p_dedupe_key text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if p_user_id is null or p_event_type is null or p_subject is null or p_dedupe_key is null then return; end if;
  insert into public.vet_subscription_notifications(user_id,event_type,channel,subject,body,status,attempts,dedupe_key,scheduled_for)
  values(p_user_id,left(p_event_type,100),'EMAIL',left(p_subject,200),left(coalesce(p_body,''),2000),'PENDING',0,left(p_dedupe_key,250),now())
  on conflict(dedupe_key) do nothing;
end;
$$;
revoke all on function public.queue_vet_email_notification(uuid,text,text,text,text) from public,anon,authenticated;

create or replace function public.trg_vet_email_service_request() returns trigger language plpgsql security definer set search_path = '' as $$
begin
 if tg_op='INSERT' and new.veterinarian_user_id is not null then
  perform public.queue_vet_email_notification(new.veterinarian_user_id,'vet_service_request_new','New veterinary service request','A farmer has sent you a veterinary service request. Open your DairiQ Vet workspace to review the request and respond.','vet-service-request:'||new.id::text||':created');
 elsif tg_op='UPDATE' and new.status is distinct from old.status and new.status in ('CANCELLED','CANCELED','WITHDRAWN') and new.veterinarian_user_id is not null then
  perform public.queue_vet_email_notification(new.veterinarian_user_id,'vet_service_request_cancelled','Veterinary service request cancelled','A farmer has cancelled a veterinary service request assigned to you. Open your DairiQ Vet workspace for details.','vet-service-request:'||new.id::text||':status:'||new.status||':'||coalesce(new.updated_at::text,''));
 end if; return new;
end; $$;
drop trigger if exists vet_email_service_request_trigger on public.vet_service_requests;
create trigger vet_email_service_request_trigger after insert or update of status on public.vet_service_requests for each row execute function public.trg_vet_email_service_request();

create or replace function public.trg_vet_email_appointment() returns trigger language plpgsql security definer set search_path = '' as $$
declare e text; s text; b text; k text;
begin
 if new.veterinarian_user_id is null then return new; end if;
 if tg_op='INSERT' then e:='vet_appointment_created'; s:='New veterinary appointment'; b:='A veterinary appointment has been added to your DairiQ calendar. Open your Vet workspace to review the appointment details.'; k:='vet-appointment:'||new.id::text||':created';
 elsif new.status is distinct from old.status or new.scheduled_at is distinct from old.scheduled_at then
  e:='vet_appointment_updated'; s:='Veterinary appointment updated'; b:='An appointment assigned to you has been updated. Open your DairiQ Vet workspace to review the latest time and status.'; k:='vet-appointment:'||new.id::text||':updated:'||coalesce(new.updated_at::text,'')||':'||coalesce(new.status,'');
 else return new; end if;
 perform public.queue_vet_email_notification(new.veterinarian_user_id,e,s,b,k); return new;
end; $$;
drop trigger if exists vet_email_appointment_trigger on public.vet_appointments;
create trigger vet_email_appointment_trigger after insert or update of status,scheduled_at on public.vet_appointments for each row execute function public.trg_vet_email_appointment();

create or replace function public.trg_vet_email_chat_message() returns trigger language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
 select veterinarian_user_id into v from public.vet_conversations where id=new.conversation_id;
 if v is not null and new.sender_user_id is distinct from v then
  perform public.queue_vet_email_notification(v,'vet_farmer_message','New message from a farmer','A farmer has sent you a message in DairiQ. Open your Vet workspace Messages section to read and reply.','vet-chat-message:'||new.id::text||':vet:'||v::text);
 end if; return new;
end; $$;
drop trigger if exists vet_email_chat_message_trigger on public.vet_chat_messages;
create trigger vet_email_chat_message_trigger after insert on public.vet_chat_messages for each row execute function public.trg_vet_email_chat_message();

create or replace function public.trg_vet_email_consultation() returns trigger language plpgsql security definer set search_path = '' as $$
begin
 if new.status is distinct from old.status and new.status in ('COMPLETED','COMPLETE') and new.veterinarian_user_id is not null then
  perform public.queue_vet_email_notification(new.veterinarian_user_id,'vet_consultation_completed','Consultation recorded','A consultation assigned to your veterinary account has been marked complete. Open DairiQ to review the clinical record.','vet-consultation:'||new.id::text||':completed:'||coalesce(new.updated_at::text,''));
 end if; return new;
end; $$;
drop trigger if exists vet_email_consultation_trigger on public.vet_consultations;
create trigger vet_email_consultation_trigger after update of status on public.vet_consultations for each row execute function public.trg_vet_email_consultation();

create or replace function public.trg_vet_email_invoice() returns trigger language plpgsql security definer set search_path = '' as $$
begin
 if new.status is distinct from old.status and new.status in ('PAID','FAILED','CANCELLED','VOID') then
  perform public.queue_vet_email_notification(new.veterinarian_user_id,'vet_invoice_'||lower(new.status),
   case new.status when 'PAID' then 'Farmer payment received' when 'FAILED' then 'Invoice payment failed' else 'Veterinary invoice updated' end,
   case new.status when 'PAID' then 'A farmer has paid an invoice issued by you. Your earnings ledger will reflect the confirmed payment.' when 'FAILED' then 'A payment attempt for an invoice issued by you failed. The farmer can retry from their DairiQ account.' else 'An invoice issued by you has been updated. Open your Vet workspace to review it.' end,
   'vet-invoice:'||new.id::text||':status:'||new.status||':'||coalesce(new.updated_at::text,''));
 end if; return new;
end; $$;
drop trigger if exists vet_email_invoice_trigger on public.vet_consultation_invoices;
create trigger vet_email_invoice_trigger after update of status on public.vet_consultation_invoices for each row execute function public.trg_vet_email_invoice();

create or replace function public.trg_vet_email_payout() returns trigger language plpgsql security definer set search_path = '' as $$
declare e text; s text; b text; k text;
begin
 if tg_op='INSERT' then e:='vet_payout_requested'; s:='Payout request received'; b:='Your DairiQ payout request has been received. You will receive another email when its status changes.'; k:='vet-payout:'||new.id::text||':requested';
 elsif new.status is distinct from old.status then
  if new.status not in ('PROCESSING','PAID','FAILED','REVERSED') then return new; end if;
  e:='vet_payout_'||lower(new.status);
  s:=case new.status when 'PROCESSING' then 'Payout processing' when 'PAID' then 'Payout completed' when 'FAILED' then 'Payout failed' else 'Payout reversed' end;
  b:=case new.status when 'PROCESSING' then 'Your payout is being processed. We will notify you when Paystack confirms the final outcome.' when 'PAID' then 'Your payout has been confirmed as successful by the payment provider.' when 'FAILED' then 'Your payout could not be completed. Open your Vet earnings workspace for the reason and next steps.' else 'A previously processed payout has been reversed. Please contact DairiQ support if you need assistance.' end;
  k:='vet-payout:'||new.id::text||':status:'||new.status||':'||coalesce(new.updated_at::text,'');
 else return new; end if;
 perform public.queue_vet_email_notification(new.veterinarian_user_id,e,s,b,k); return new;
end; $$;
drop trigger if exists vet_email_payout_trigger on public.vet_payout_requests;
create trigger vet_email_payout_trigger after insert or update of status on public.vet_payout_requests for each row execute function public.trg_vet_email_payout();

create or replace function public.trg_vet_email_verification() returns trigger language plpgsql security definer set search_path = '' as $$
begin
 if new.verification_status is distinct from old.verification_status and new.verification_status in ('APPROVED','REJECTED','SUSPENDED') then
  perform public.queue_vet_email_notification(new.user_id,'vet_verification_'||lower(new.verification_status),
   case new.verification_status when 'APPROVED' then 'Veterinarian account approved' when 'REJECTED' then 'Veterinarian application update' else 'Veterinarian account status changed' end,
   case new.verification_status when 'APPROVED' then 'Your DairiQ veterinarian profile has been approved. You can now access the full Vet workspace.' when 'REJECTED' then 'Your DairiQ veterinarian application was not approved. Sign in to review the decision and any available feedback.' else 'Your DairiQ veterinarian account status has changed. Please sign in or contact support for details.' end,
   'vet-verification:'||new.user_id::text||':'||new.verification_status||':'||coalesce(new.updated_at::text,''));
 end if; return new;
end; $$;
drop trigger if exists vet_email_verification_trigger on public.veterinarian_profiles;
create trigger vet_email_verification_trigger after update of verification_status on public.veterinarian_profiles for each row execute function public.trg_vet_email_verification();

revoke all on function public.trg_vet_email_service_request() from public,anon,authenticated;
revoke all on function public.trg_vet_email_appointment() from public,anon,authenticated;
revoke all on function public.trg_vet_email_chat_message() from public,anon,authenticated;
revoke all on function public.trg_vet_email_consultation() from public,anon,authenticated;
revoke all on function public.trg_vet_email_invoice() from public,anon,authenticated;
revoke all on function public.trg_vet_email_payout() from public,anon,authenticated;
revoke all on function public.trg_vet_email_verification() from public,anon,authenticated;
